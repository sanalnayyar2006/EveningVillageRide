"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  CanvasTexture,
  Color,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type PerspectiveCamera,
} from "three";
import { ambient, windStrength } from "@/game/ambient/ambientState";
import { PuffPool, type PuffStyle } from "@/game/ambient/particles";
import { MAX_DT } from "@/game/core/frameOrder";
import { provideSubjects } from "@/game/moments/subjects";
import { HAND_PUMP } from "@/game/world/data/structures";
import { heightAt } from "@/game/world/terrain";
import { mulberry32, smoothstep } from "@/utils/math";

/** Gulal: pink, green, yellow, violet and saffron. */
const COLOURS = ["#ff3d8b", "#2fc46b", "#ffd23a", "#8a4dff", "#ff8a1f"].map(
  (hex) => new Color(hex),
);
const POWDER: PuffStyle[] = COLOURS.map((color) => ({
  color,
  life: [2, 3.5],
  size: [0.3, 2.2],
  opacity: 0.55,
  lift: 0.05,
  drag: 0.45,
}));
/** Where handfuls are thrown, round the hand pump (metres east, south of it). */
const THROWERS: [number, number][] = [
  [3, 2],
  [-2.5, 3.5],
  [5, -2],
  [-4, -1.5],
];
const THROW_GAP = { min: 0.7, max: 2 };
const SPLASHES = 70;
const SPLASH_SPREAD = 9;
const WIND_DIRECTION = { x: 0.86, z: 0.51 };
/** Powder settles into the dust, so what's left on the ground is a little duller than the cloud. */
const DUST = new Color("#8a6b4a");

/** A soft, ragged stain of spilt powder, white on black, for an alpha map. */
function stainTexture(random: () => number): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9; i++) {
    const x = size / 2 + (random() - 0.5) * size * 0.45;
    const y = size / 2 + (random() - 0.5) * size * 0.45;
    const r = size * (0.12 + random() * 0.2);
    const blob = ctx.createRadialGradient(x, y, 0, x, y, r);
    blob.addColorStop(0, "rgba(255,255,255,0.75)");
    blob.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = blob;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

/** Holi: clouds of coloured powder by the hand pump, and the ground stained every colour. */
export function HoliColours() {
  const camera = useThree((state) => state.camera as PerspectiveCamera);
  const viewportHeight = useThree((state) => state.size.height * state.viewport.dpr);
  const state = useMemo(() => {
    const random = mulberry32(77);
    return {
      pool: new PuffPool(600),
      random,
      timers: THROWERS.map(() => random() * THROW_GAP.max),
    };
  }, []);

  const splashes = useMemo(() => {
    const random = mulberry32(78);
    const geometry = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const material = new MeshStandardMaterial({
      roughness: 1,
      transparent: true,
      depthWrite: false,
      alphaMap: stainTexture(random),
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new InstancedMesh(geometry, material, SPLASHES);
    const matrix = new Matrix4();
    const turn = new Quaternion();
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < SPLASHES; i++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(random()) * SPLASH_SPREAD;
      const x = HAND_PUMP.x + Math.cos(angle) * distance;
      const z = HAND_PUMP.z + Math.sin(angle) * distance;
      const size = 0.6 + random() * 1.2;
      matrix.compose(
        new Vector3(x, heightAt(x, z) + 0.03, z),
        turn.setFromAxisAngle(up, random() * Math.PI),
        new Vector3(size, 1, size * (0.6 + random() * 0.4)),
      );
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, COLOURS[i % COLOURS.length]!.clone().lerp(DUST, 0.3));
    }
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    return mesh;
  }, []);

  useEffect(
    () => () => {
      state.pool.dispose();
      const material = splashes.material as MeshStandardMaterial;
      splashes.geometry.dispose();
      material.alphaMap?.dispose();
      material.dispose();
      splashes.dispose();
    },
    [state, splashes],
  );

  useEffect(
    () =>
      provideSubjects("holi", () => [
        {
          x: HAND_PUMP.x,
          y: heightAt(HAND_PUMP.x, HAND_PUMP.z) + 1.6,
          z: HAND_PUMP.z,
          radius: 3.5,
        },
      ]),
    [],
  );

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, MAX_DT);
    const { pool, random, timers } = state;
    const spread = (amount: number) => (random() - 0.5) * 2 * amount;

    THROWERS.forEach(([east, south], i) => {
      timers[i]! -= dt;
      if (timers[i]! > 0) return;
      timers[i] = THROW_GAP.min + random() * (THROW_GAP.max - THROW_GAP.min);
      const x = HAND_PUMP.x + east;
      const z = HAND_PUMP.z + south;
      const y = heightAt(x, z) + 1.4;
      const style = POWDER[Math.floor(random() * POWDER.length)]!;
      // A handful flung up and outwards.
      const angle = random() * Math.PI * 2;
      for (let p = 0; p < 18; p++) {
        pool.emit(
          style,
          x + spread(0.2),
          y + spread(0.2),
          z + spread(0.2),
          Math.cos(angle) * 1.5 + spread(1.2),
          1.2 + random() * 1.4,
          Math.sin(angle) * 1.5 + spread(1.2),
          random,
        );
      }
    });

    const wind = windStrength() * 1.2;
    pool.update(dt, WIND_DIRECTION.x * wind, WIND_DIRECTION.z * wind);
    const uniforms = pool.material.uniforms;
    uniforms.uPixelsPerMetre!.value =
      viewportHeight / (2 * Math.tan(MathUtils.degToRad(camera.fov) / 2));
    uniforms.uLight!.value = 1 - 0.6 * smoothstep(0, 1, ambient.dayProgress);
  });

  return (
    <>
      <points geometry={state.pool.geometry} material={state.pool.material} frustumCulled={false} />
      <primitive object={splashes} />
    </>
  );
}
