"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  MathUtils,
  ShaderMaterial,
  type PerspectiveCamera,
} from "three";
import { ambient } from "@/game/ambient/ambientState";
import { provideSubjects, type Subject } from "@/game/moments/subjects";
import { localToWorld } from "@/game/world/data/geometry";
import { HOUSES } from "@/game/world/data/layout";
import { TEMPLE } from "@/game/world/data/structures";
import { PLINTH, wallTop } from "@/game/world/scenery/houses";
import { heightAt } from "@/game/world/terrain";
import { mulberry32, smoothstep } from "@/utils/math";

/** Metres between lamps along a row. */
const SPACING = 0.8;
/** Rows further away than this aren't worth judging a photo against (m). */
const SUBJECT_RANGE = 80;
/** How big a flame's glow is (m); never drawn smaller than a couple of pixels, so far rows still twinkle. */
const GLOW_SIZE = 0.22;

interface Row {
  /** Lamp positions, world space. */
  lamps: [number, number, number][];
  /** The middle of the row and half its length, for framing it in a photo. */
  centre: [number, number, number];
  halfLength: number;
}

/** A straight row of lamps along a building's local X, at local depth `z` and height `y`. */
function row(
  x: number,
  z: number,
  rot: number,
  ground: number,
  length: number,
  localZ: number,
  y: number,
): Row {
  const count = Math.max(2, Math.floor(length / SPACING));
  const lamps: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const along = (i / (count - 1) - 0.5) * length;
    const [wx, wz] = localToWorld(x, z, rot, along, localZ);
    lamps.push([wx, ground + y, wz]);
  }
  const [cx, cz] = localToWorld(x, z, rot, 0, localZ);
  return { lamps, centre: [cx, ground + y, cz], halfLength: length / 2 };
}

/**
 * Where the lamps go: along the front of every flat roof, on the doorstep of
 * houses with tiled roofs (there's no edge to stand them on), and right round
 * the temple plinth.
 */
function lampRows(): Row[] {
  const rows = HOUSES.map((house) => {
    const ground = heightAt(house.x, house.z);
    const front = house.d / 2;
    return house.roof === "flat"
      ? row(house.x, house.z, house.rot, ground, house.w - 0.2, front - 0.08, wallTop(house) + 0.03)
      : row(house.x, house.z, house.rot, ground, house.w, front + 0.12, PLINTH + 0.03);
  });
  const ground = heightAt(TEMPLE.x, TEMPLE.z);
  const { w, d, h } = TEMPLE.plinth;
  for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const side = turn === 0 || turn === Math.PI ? w : d;
    const depth = turn === 0 || turn === Math.PI ? d : w;
    rows.push(row(TEMPLE.x, TEMPLE.z, TEMPLE.rot + turn, ground, side - 0.4, depth / 2 - 0.15, h));
  }
  return rows;
}

/**
 * Diwali: thousands of little oil lamps as one cloud of glowing points, each
 * flickering on its own, brighter as it gets dark.
 */
export function Diyas() {
  const camera = useThree((state) => state.camera as PerspectiveCamera);
  const viewportHeight = useThree((state) => state.size.height * state.viewport.dpr);
  const { geometry, material, rows } = useMemo(() => {
    const rows = lampRows();
    const lamps = rows.flatMap((r) => r.lamps);
    const random = mulberry32(404);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(lamps.flat()), 3));
    geometry.setAttribute(
      "aPhase",
      new BufferAttribute(
        Float32Array.from(lamps, () => random() * 100),
        1,
      ),
    );
    geometry.computeBoundingSphere();
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uPixelsPerMetre: { value: 600 }, uTime: { value: 0 }, uGlow: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uPixelsPerMetre;
        uniform float uTime;
        varying float vFlicker;
        void main() {
          vec4 view = modelViewMatrix * vec4(position + vec3(0.0, 0.06, 0.0), 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = max(2.0, ${GLOW_SIZE.toFixed(2)} * uPixelsPerMetre / -view.z);
          vFlicker = 0.8 + 0.12 * sin(uTime * 9.0 + aPhase) + 0.08 * sin(uTime * 23.0 + aPhase * 1.7);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlow;
        varying float vFlicker;
        void main() {
          float edge = length(gl_PointCoord - 0.5) * 2.0;
          float core = 1.0 - smoothstep(0.0, 0.45, edge);
          float halo = 1.0 - smoothstep(0.2, 1.0, edge);
          float light = (core + halo * 0.35) * vFlicker * uGlow;
          if (light < 0.01) discard;
          gl_FragColor = vec4(vec3(1.0, 0.62, 0.22) * light, 1.0);
        }`,
    });
    return { geometry, material, rows };
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useEffect(
    () =>
      provideSubjects("diyas", (eye) => {
        const near: Subject[] = [];
        for (const { centre, halfLength } of rows) {
          const [x, y, z] = centre;
          if (Math.hypot(x - eye.x, z - eye.z) > SUBJECT_RANGE) continue;
          near.push({ x, y, z, radius: halfLength, solid: 0.5 });
        }
        return near;
      }),
    [rows],
  );

  useFrame(() => {
    const { uniforms } = material;
    uniforms.uPixelsPerMetre!.value =
      viewportHeight / (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2));
    uniforms.uTime!.value = ambient.time;
    // Barely there against the sunset; bright enough to bloom once dusk falls.
    uniforms.uGlow!.value = 0.5 + 2.5 * smoothstep(0.15, 0.6, ambient.dayProgress);
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}
