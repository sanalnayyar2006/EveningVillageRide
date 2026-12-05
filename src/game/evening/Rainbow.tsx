"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  MathUtils,
  RingGeometry,
  ShaderMaterial,
  Vector3,
  type Mesh,
} from "three";
import { ambient } from "@/game/ambient/ambientState";
import { sunDirectionAt } from "@/game/lighting/lightingConfig";
import { provideSubjects } from "@/game/moments/subjects";
import { smoothstep } from "@/utils/math";

/** How far away the bow is drawn (m): beyond the village, in front of the far hills. */
const DISTANCE = 700;
/** A primary rainbow sits 40–42° from the point opposite the sun, violet inside, red outside. */
const INNER = DISTANCE * Math.tan(MathUtils.degToRad(40));
const OUTER = DISTANCE * Math.tan(MathUtils.degToRad(42.5));
/** It fades as the drizzle eases off towards dusk. */
const FADE = { from: 0.4, to: 0.55 };

const antiSun = new Vector3();
const up = new Vector3();
const top = new Vector3();

/** The point opposite the sun, and the "up" across the bow, for evening progress 0..1. */
function bowAxes(dayProgress: number) {
  sunDirectionAt(dayProgress, antiSun).negate();
  up.set(0, 1, 0).addScaledVector(antiSun, -antiSun.y).normalize();
}

/** A rainbow in the east while the sun breaks through the drizzle. */
export function Rainbow() {
  const camera = useThree((state) => state.camera);
  const mesh = useRef<Mesh>(null);
  const { geometry, material } = useMemo(
    () => ({
      geometry: new RingGeometry(INNER, OUTER, 160, 1),
      material: new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uOpacity: { value: 0 }, uEyeHeight: { value: 0 } },
        vertexShader: /* glsl */ `
          varying float vAcross;
          varying float vHeight;
          void main() {
            vAcross = (length(position.xy) - ${INNER.toFixed(1)}) / ${(OUTER - INNER).toFixed(1)};
            vec4 world = modelMatrix * vec4(position, 1.0);
            vHeight = world.y;
            gl_Position = projectionMatrix * viewMatrix * world;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          uniform float uEyeHeight;
          varying float vAcross;
          varying float vHeight;
          // Violet (0) to red (1).
          vec3 spectrum(float t) {
            return clamp(vec3(
              1.6 * t - 0.4 + 0.7 * smoothstep(0.15, 0.0, t),
              1.0 - abs(t - 0.5) * 2.4,
              1.2 - 2.2 * t
            ), 0.0, 1.0);
          }
          void main() {
            float band = sin(3.14159 * clamp(vAcross, 0.0, 1.0));
            // Thins out where it meets the hills.
            float ground = smoothstep(uEyeHeight - 10.0, uEyeHeight + 60.0, vHeight);
            gl_FragColor = vec4(spectrum(vAcross) * band * ground * uOpacity, 1.0);
          }`,
      }),
    }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  // The top of the arc: aim at it, and close enough to fill the frame.
  useEffect(
    () =>
      provideSubjects("rainbow", (eye) => {
        bowAxes(ambient.dayProgress);
        top
          .copy(antiSun)
          .multiplyScalar(DISTANCE)
          .addScaledVector(up, (INNER + OUTER) / 2)
          .add(eye);
        return [{ x: top.x, y: top.y, z: top.z, radius: OUTER * 0.35 }];
      }),
    [],
  );

  useFrame(() => {
    const bow = mesh.current;
    if (!bow) return;
    bowAxes(ambient.dayProgress);
    bow.position.copy(camera.position).addScaledVector(antiSun, DISTANCE);
    // A ring looks the same any way up, so only its facing matters.
    bow.lookAt(camera.position);
    const { uniforms } = material;
    uniforms.uOpacity!.value = 0.5 * (1 - smoothstep(FADE.from, FADE.to, ambient.dayProgress));
    uniforms.uEyeHeight!.value = camera.position.y;
    bow.visible = uniforms.uOpacity!.value > 0.001;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} />;
}
