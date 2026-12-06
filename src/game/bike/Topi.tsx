"use client";

import { RIDER_MATERIALS as mat } from "./bikeMaterials";

/** The round Himachali cap: grey felt with an embroidered band, tipped back a little. */
export function Topi() {
  return (
    <group position={[0, 0.07, -0.01]} rotation-x={-0.12}>
      <mesh castShadow material={mat.topi} position-y={0.02}>
        <cylinderGeometry args={[0.098, 0.105, 0.075, 18]} />
      </mesh>
      <mesh castShadow material={mat.topiBand}>
        <cylinderGeometry args={[0.107, 0.107, 0.032, 18, 1, true]} />
      </mesh>
    </group>
  );
}
