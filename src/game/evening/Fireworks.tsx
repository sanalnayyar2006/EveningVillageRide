"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  MathUtils,
  ShaderMaterial,
  type PerspectiveCamera,
} from "three";
import { ambient } from "@/game/ambient/ambientState";
import { events } from "@/game/core/events";
import { MAX_DT } from "@/game/core/frameOrder";
import { provideSubjects } from "@/game/moments/subjects";
import { HOUSES } from "@/game/world/data/layout";
import { heightAt } from "@/game/world/terrain";
import { useBikeStore } from "@/store/bikeStore";
import { mulberry32 } from "@/utils/math";

const MAX_SPARKS = 1600;
const SPARKS_PER_BURST = 90;
const PALETTE = ["#ffcf6b", "#ff5a4a", "#7dff9e", "#ff74d8", "#fff2d8", "#7fb8ff"].map(
  (hex) => new Color(hex),
);
/** Rockets start going up once it's dark enough to see them. */
const FROM_PROGRESS = 0.45;
/** Seconds between rockets. */
const GAP = { min: 2.5, max: 6 };
/** Launched from a rooftop this far from the rider (m), so they're always in sight. */
const LAUNCH_RANGE = { min: 35, max: 150 };
const RISE_SPEED = 30;
const BURST_HEIGHT = { min: 32, max: 50 };
const GRAVITY = -4;
/** A burst counts as a photo subject while it's spread wide and still bright (s). */
const PHOTOGENIC = { from: 0.15, to: 1.5 };
const BURST_RADIUS = 9;

interface Rocket {
  x: number;
  y: number;
  z: number;
  burstAt: number;
  color: Color;
}

interface Burst {
  x: number;
  y: number;
  z: number;
  age: number;
}

/**
 * Diwali rockets: one rises from a rooftop on a fading trail, then bursts into
 * a ball of sparks that drift down and die. All sparks are one point cloud.
 */
class Sparks {
  readonly geometry = new BufferGeometry();
  readonly material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uPixelsPerMetre: { value: 600 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uPixelsPerMetre;
      varying vec3 vColor;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = max(1.5, aSize * uPixelsPerMetre / -view.z);
        vColor = aColor;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float edge = length(gl_PointCoord - 0.5) * 2.0;
        float glow = 1.0 - smoothstep(0.0, 1.0, edge);
        if (glow < 0.01) discard;
        // A little over full colour, to bloom; much more and tone mapping washes every burst out to white.
        gl_FragColor = vec4(vColor * glow * 1.4, glow);
      }`,
  });
  private readonly position = new Float32Array(MAX_SPARKS * 3);
  private readonly velocity = new Float32Array(MAX_SPARKS * 3);
  private readonly base = new Float32Array(MAX_SPARKS * 3);
  private readonly color = new Float32Array(MAX_SPARKS * 3);
  private readonly size = new Float32Array(MAX_SPARKS);
  private readonly startSize = new Float32Array(MAX_SPARKS);
  private readonly age = new Float32Array(MAX_SPARKS);
  private readonly life = new Float32Array(MAX_SPARKS);
  private count = 0;

  constructor() {
    this.geometry.setAttribute("position", new BufferAttribute(this.position, 3));
    this.geometry.setAttribute("aColor", new BufferAttribute(this.color, 3));
    this.geometry.setAttribute("aSize", new BufferAttribute(this.size, 1));
    this.geometry.setDrawRange(0, 0);
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    c: Color,
    size: number,
    life: number,
  ) {
    if (this.count >= MAX_SPARKS) return;
    const i = this.count++;
    this.position.set([x, y, z], i * 3);
    this.velocity.set([vx, vy, vz], i * 3);
    this.base.set([c.r, c.g, c.b], i * 3);
    this.startSize[i] = size;
    this.age[i] = 0;
    this.life[i] = life;
  }

  update(dt: number) {
    let i = 0;
    const keep = Math.pow(0.35, dt);
    while (i < this.count) {
      this.age[i]! += dt;
      if (this.age[i]! >= this.life[i]!) {
        this.moveLast(i);
        continue;
      }
      const t = this.age[i]! / this.life[i]!;
      const v = i * 3;
      this.velocity[v] = this.velocity[v]! * keep;
      this.velocity[v + 1] = this.velocity[v + 1]! * keep + GRAVITY * dt;
      this.velocity[v + 2] = this.velocity[v + 2]! * keep;
      for (let k = 0; k < 3; k++) this.position[v + k]! += this.velocity[v + k]! * dt;
      // Fades out, with a last flicker as it dies.
      const fade = (1 - t) * (t > 0.7 ? 0.6 + 0.4 * Math.sin(this.age[i]! * 60) : 1);
      for (let k = 0; k < 3; k++) this.color[v + k] = this.base[v + k]! * fade;
      this.size[i] = this.startSize[i]! * (1 - 0.5 * t);
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    for (const name of ["position", "aColor", "aSize"]) {
      this.geometry.getAttribute(name).needsUpdate = true;
    }
  }

  private moveLast(i: number) {
    const last = --this.count;
    if (i === last) return;
    for (const array of [this.position, this.velocity, this.base, this.color]) {
      array.copyWithin(i * 3, last * 3, last * 3 + 3);
    }
    this.startSize[i] = this.startSize[last]!;
    this.age[i] = this.age[last]!;
    this.life[i] = this.life[last]!;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Rockets over the village after dark on Diwali, each bursting with a bang. */
export function Fireworks() {
  const camera = useThree((state) => state.camera as PerspectiveCamera);
  const viewportHeight = useThree((state) => state.size.height * state.viewport.dpr);
  const state = useMemo(
    () => ({
      sparks: new Sparks(),
      random: mulberry32(1031),
      rockets: [] as Rocket[],
      bursts: [] as Burst[],
      nextIn: 1,
    }),
    [],
  );

  useEffect(() => () => state.sparks.dispose(), [state]);

  useEffect(
    () =>
      provideSubjects("fireworks", () =>
        state.bursts
          .filter((b) => b.age > PHOTOGENIC.from && b.age < PHOTOGENIC.to)
          .map((b) => ({ x: b.x, y: b.y, z: b.z, radius: BURST_RADIUS })),
      ),
    [state],
  );

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, MAX_DT);
    const { sparks, random, rockets, bursts } = state;

    state.nextIn -= dt;
    if (state.nextIn <= 0 && ambient.dayProgress >= FROM_PROGRESS) {
      // Sometimes two go up together.
      state.nextIn = random() < 0.25 ? 0.4 : GAP.min + random() * (GAP.max - GAP.min);
      const bike = useBikeStore.getState().telemetry;
      const near = HOUSES.filter((h) => {
        const d = Math.hypot(h.x - bike.x, h.z - bike.z);
        return d > LAUNCH_RANGE.min && d < LAUNCH_RANGE.max;
      });
      const house = near[Math.floor(random() * near.length)];
      if (house) {
        const ground = heightAt(house.x, house.z);
        rockets.push({
          x: house.x,
          y: ground + 4,
          z: house.z,
          burstAt: ground + BURST_HEIGHT.min + random() * (BURST_HEIGHT.max - BURST_HEIGHT.min),
          color: PALETTE[Math.floor(random() * PALETTE.length)]!,
        });
      }
    }

    for (let r = rockets.length - 1; r >= 0; r--) {
      const rocket = rockets[r]!;
      rocket.y += RISE_SPEED * dt;
      sparks.emit(rocket.x, rocket.y, rocket.z, 0, -2, 0, PALETTE[0]!, 0.25, 0.5);
      if (rocket.y < rocket.burstAt) continue;
      rockets.splice(r, 1);
      for (let s = 0; s < SPARKS_PER_BURST; s++) {
        // Even directions over a sphere, at a spread of speeds so the ball has depth.
        const u = random() * 2 - 1;
        const angle = random() * Math.PI * 2;
        const flat = Math.sqrt(1 - u * u);
        const speed = 14 + random() * 6;
        sparks.emit(
          rocket.x,
          rocket.y,
          rocket.z,
          flat * Math.cos(angle) * speed,
          u * speed,
          flat * Math.sin(angle) * speed,
          rocket.color,
          0.9,
          1.6 + random() * 0.9,
        );
      }
      bursts.push({ x: rocket.x, y: rocket.y, z: rocket.z, age: 0 });
      events.emit("ambient:firework", { position: [rocket.x, rocket.y, rocket.z] });
    }

    for (const burst of bursts) burst.age += dt;
    state.bursts = bursts.filter((b) => b.age < PHOTOGENIC.to);

    sparks.update(dt);
    sparks.material.uniforms.uPixelsPerMetre!.value =
      viewportHeight / (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2));
  });

  return (
    <points
      geometry={state.sparks.geometry}
      material={state.sparks.material}
      frustumCulled={false}
    />
  );
}
