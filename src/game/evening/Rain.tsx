"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, ShaderMaterial, Vector3 } from "three";
import { ambient, windStrength } from "@/game/ambient/ambientState";
import { MAX_DT } from "@/game/core/frameOrder";
import { mulberry32, smoothstep } from "@/utils/math";

const STREAKS = 2400;
/** The box of rain that travels with the camera (m): wide enough that its edges are never seen. */
const BOX = new Vector3(44, 26, 44);
/** Falling speed (m/s) and streak length (m). */
const FALL = 9;
const LENGTH = 0.5;
/** The breeze slants the rain towards the east-south-east, like everything else. */
const WIND = { x: 0.86, z: 0.51, speed: 2.2 };

/**
 * Monsoon drizzle: thin streaks falling all around the camera. Each streak is
 * a seed in a box that tiles the world; the shader shifts the rain by how
 * far it has fallen and wraps it round the camera, so no streak is moved on
 * the CPU.
 */
export function Rain() {
  const camera = useThree((state) => state.camera);
  const { geometry, material } = useMemo(() => {
    const random = mulberry32(31);
    const seeds = new Float32Array(STREAKS * 2 * 3);
    const ends = new Float32Array(STREAKS * 2);
    for (let i = 0; i < STREAKS; i++) {
      const seed = [random(), random(), random()];
      seeds.set(seed, i * 6);
      seeds.set(seed, i * 6 + 3);
      ends[i * 2 + 1] = 1;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(seeds, 3));
    geometry.setAttribute("aEnd", new BufferAttribute(ends, 1));

    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uCamera: { value: new Vector3() },
        /** How far the rain has drifted so far, kept within one box. */
        uDrift: { value: new Vector3() },
        uVelocity: { value: new Vector3(0, -FALL, 0) },
        uBox: { value: BOX },
        uLight: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aEnd;
        uniform vec3 uCamera;
        uniform vec3 uDrift;
        uniform vec3 uVelocity;
        uniform vec3 uBox;
        varying float vFade;
        void main() {
          vec3 p = mod(position * uBox + uDrift - uCamera + uBox * 0.5, uBox)
            - uBox * 0.5 + uCamera;
          p -= normalize(uVelocity) * ${LENGTH.toFixed(2)} * aEnd;
          vFade = 1.0 - smoothstep(0.35, 1.0, length(p.xz - uCamera.xz) / (uBox.x * 0.5));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(vec3(0.82, 0.84, 0.88) * uLight, 0.32 * vFade);
        }`,
    });
    return { geometry, material };
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, MAX_DT);
    const { uniforms } = material;
    const wind = windStrength() * WIND.speed;
    const velocity = uniforms.uVelocity!.value.set(WIND.x * wind, -FALL, WIND.z * wind);
    const drift = uniforms.uDrift!.value.addScaledVector(velocity, dt);
    drift.set(drift.x % BOX.x, drift.y % BOX.y, drift.z % BOX.z);
    uniforms.uCamera!.value.copy(camera.position);
    uniforms.uLight!.value = 1 - 0.6 * smoothstep(0, 1, ambient.dayProgress);
  });

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}
