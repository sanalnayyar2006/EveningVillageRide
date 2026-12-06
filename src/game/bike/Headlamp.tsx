"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, MeshBasicMaterial, Object3D, Quaternion, Vector3, type SpotLight } from "three";
import { ambient } from "@/game/ambient/ambientState";
import { smoothstep } from "@/utils/math";
import { HEAD_ANGLE } from "./bikeGeometry";

/** The lamp glass, in steering-assembly space (tilted back by the head angle). */
const LENS = new Vector3(0, 0.165, 0.135);
/** The beam drops this much per metre ahead, so it lights the road from a few metres out. */
const BEAM_DROP = 0.08;
const BEAM = {
  /** Candela at full dusk: a warm pool on the road, not a car headlight. */
  intensity: 38,
  angle: 0.42,
  penumbra: 0.75,
  distance: 32,
  decay: 1.6,
  color: "#ffdcaa",
};
/** The lamp comes on as the light goes: off at golden hour, full on near dusk. */
const ON = { from: 0.45, to: 0.85 };

/** The beam direction in steering space: level-ish forward in bike space, tilted back by the head angle. */
const AIM = new Vector3(0, -BEAM_DROP, 1)
  .normalize()
  .applyAxisAngle(new Vector3(1, 0, 0), HEAD_ANGLE);
const LENS_TURN = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), AIM);
const GLASS_OFF = new Color("#6b5a40");
const GLASS_ON = new Color(BEAM.color).multiplyScalar(4);

/**
 * The roadster's lamp: a spotlight that turns with the handlebars and a glass that glows, both
 * brightening as dusk falls. Mount it inside the steering assembly. The light is always in the
 * scene, at zero when it's off, so switching it on never makes every material recompile.
 */
export function Headlamp() {
  const light = useRef<SpotLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const glass = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);

  useLayoutEffect(() => {
    target.position.copy(LENS).addScaledVector(AIM, 10);
    if (light.current) light.current.target = target;
    return () => glass.dispose();
  }, [target, glass]);

  useFrame(() => {
    const on = smoothstep(ON.from, ON.to, ambient.dayProgress);
    if (light.current) light.current.intensity = BEAM.intensity * on;
    glass.color.lerpColors(GLASS_OFF, GLASS_ON, on);
  });

  return (
    <group>
      <spotLight
        ref={light}
        position={LENS}
        color={BEAM.color}
        intensity={0}
        angle={BEAM.angle}
        penumbra={BEAM.penumbra}
        distance={BEAM.distance}
        decay={BEAM.decay}
      />
      <primitive object={target} />
      <mesh position={LENS} quaternion={LENS_TURN} material={glass}>
        <circleGeometry args={[0.03, 16]} />
      </mesh>
    </group>
  );
}
