"use client";

import { createPortal, useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import {
  CylinderGeometry,
  Group,
  Mesh,
  Quaternion,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ModelSlot } from "@/game/assets/ModelSlot";
import { applyEntryTransform, type LoadedModel } from "@/game/assets/useAsset";
import { Merged } from "@/game/core/Merged";
import { bikeById } from "@/game/unlocks/unlocks";
import { useBikeStore } from "@/store/bikeStore";
import { useWardrobeStore } from "@/store/wardrobeStore";
import { BIKE_CONFIG } from "./bikeConfig";
import { BIKE_POINTS, GRIP_LOCAL, HEAD_ANGLE } from "./bikeGeometry";
import { BIKE_MATERIALS, BIKE_MATERIALS as mat } from "./bikeMaterials";
import { Headlamp } from "./Headlamp";
import { Rider, riderPosture, STOPPED_TILT } from "./Rider";

const WHEEL_RADIUS = BIKE_CONFIG.wheelRadius;
const UP = new Vector3(0, 1, 0);
/** Every tube is this one cylinder, scaled and rotated into place. */
const UNIT_TUBE = new CylinderGeometry(1, 1, 1, 8);

const P = BIKE_POINTS;
const at = (x: number, y: number, z: number) => new Vector3(x, y, z);
const withX = (v: Vector3, x: number) => v.clone().setX(x);
const offset = (v: Vector3, x: number, y: number, z: number) => v.clone().add(at(x, y, z));

/** Extra points for the frame, carrier and handlebars (bike space unless noted). */
const POINTS = {
  seatPostTop: at(0, 0.85, -0.24),
  chainstayLeft: withX(P.bottomBracket, 0.06),
  chainstayRight: withX(P.bottomBracket, -0.06),
  rearDropoutLeft: withX(P.rearAxle, 0.065),
  rearDropoutRight: withX(P.rearAxle, -0.065),
  seatstayLeft: withX(P.seatCluster, 0.03),
  seatstayRight: withX(P.seatCluster, -0.03),
  lowerTopTubeFront: offset(P.headBottom, 0, 0.06, -0.02),
  lowerTopTubeBack: offset(P.seatCluster, 0, -0.12, 0.03),
  rackFront: at(0, 0.8, -0.27),
  rackStrutLeft: at(0.07, 0.8, -0.62),
  rackStrutRight: at(-0.07, 0.8, -0.62),
  // The rest are inside the tilted steering assembly.
  forkTopLeft: at(0.05, 0, 0),
  forkTopRight: at(-0.05, 0, 0),
  forkAxleLeft: withX(P.forkAxleLocal, 0.05),
  forkAxleRight: withX(P.forkAxleLocal, -0.05),
  stemBottom: at(0, 0.18, 0),
  stemTop: at(0, 0.37, 0),
  barBendLeft: at(0.11, 0.385, -0.02),
  barBendRight: at(-0.11, 0.385, -0.02),
  gripLeft: GRIP_LOCAL.clone(),
  gripRight: withX(GRIP_LOCAL, -GRIP_LOCAL.x),
};

/** A straight tube between two points. */
function Tube({
  from,
  to,
  radius,
  material = mat.frame,
}: {
  from: Vector3;
  to: Vector3;
  radius: number;
  material?: Material;
}) {
  const transform = useMemo(() => {
    const direction = new Vector3().subVectors(to, from);
    return {
      position: new Vector3().addVectors(from, to).multiplyScalar(0.5),
      quaternion: new Quaternion().setFromUnitVectors(UP, direction.clone().normalize()),
      length: direction.length(),
    };
  }, [from, to]);

  return (
    <mesh
      geometry={UNIT_TUBE}
      material={material}
      position={transform.position}
      quaternion={transform.quaternion}
      scale={[radius, transform.length, radius]}
    />
  );
}

/** All 14 spokes merged into one geometry, shared by both wheels. */
const SPOKES = (() => {
  const count = 14;
  const hubRadius = 0.03;
  const length = WHEEL_RADIUS - 0.06;
  const spokes = [];
  for (let i = 0; i < count; i++) {
    const spoke = new CylinderGeometry(0.003, 0.003, length, 3);
    spoke.translate(0, length / 2 + hubRadius, 0);
    spoke.rotateX((i / count) * Math.PI * 2);
    spokes.push(spoke);
  }
  return mergeGeometries(spokes);
})();

function Wheel({ wheelRef }: { wheelRef: React.Ref<Group> }) {
  return (
    <group ref={wheelRef}>
      <Merged>
        <mesh material={mat.tire} rotation-y={Math.PI / 2}>
          <torusGeometry args={[WHEEL_RADIUS - 0.022, 0.024, 8, 32]} />
        </mesh>
        <mesh material={mat.chrome} rotation-y={Math.PI / 2}>
          <torusGeometry args={[WHEEL_RADIUS - 0.05, 0.01, 6, 32]} />
        </mesh>
        <mesh geometry={SPOKES} material={mat.chrome} />
        <mesh material={mat.chrome} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.025, 0.025, 0.1, 10]} />
        </mesh>
      </Merged>
    </group>
  );
}

/** A mudguard covering 3/4 of a turn around the axle, starting at `startAngle`. */
function Mudguard({ startAngle }: { startAngle: number }) {
  return (
    <mesh material={mat.frame} rotation={[startAngle, Math.PI / 2, 0, "YXZ"]}>
      <torusGeometry args={[WHEEL_RADIUS + 0.03, 0.03, 4, 20, Math.PI * 0.75]} />
    </mesh>
  );
}

const CHAIN_GUARD_TILT = Math.atan2(
  P.rearAxle.y - P.bottomBracket.y,
  P.bottomBracket.z - P.rearAxle.z,
);

/** A wicker basket on the handlebars, in steering-assembly space but standing upright. */
function Basket() {
  const w = 0.36;
  const h = 0.22;
  const d = 0.26;
  const t = 0.012;
  return (
    <group position={[0, 0.14, 0.26]} rotation-x={HEAD_ANGLE}>
      <mesh castShadow material={mat.wicker} position={[0, -h / 2, 0]}>
        <boxGeometry args={[w, t, d]} />
      </mesh>
      {[1, -1].map((side) => (
        <group key={side}>
          <mesh castShadow material={mat.wicker} position={[(side * w) / 2, 0, 0]}>
            <boxGeometry args={[t, h, d]} />
          </mesh>
          <mesh castShadow material={mat.wicker} position={[0, 0, (side * d) / 2]}>
            <boxGeometry args={[w, h, t]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Two milk cans hanging either side of the rear carrier. */
function MilkCans() {
  return (
    <>
      {[1, -1].map((side) => (
        <group key={side} position={[side * 0.2, 0.62, -0.56]}>
          <mesh castShadow material={mat.milkCan}>
            <cylinderGeometry args={[0.1, 0.11, 0.34, 14]} />
          </mesh>
          <mesh castShadow material={mat.milkCan} position-y={0.2}>
            <cylinderGeometry args={[0.06, 0.09, 0.06, 14]} />
          </mesh>
          <mesh castShadow material={mat.frame} position-y={0.24}>
            <cylinderGeometry args={[0.062, 0.062, 0.02, 14]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** The parts that move, from whichever bike is drawn (the model file or the procedural one). */
interface BikeParts {
  steer: Object3D | null;
  wheelFront: Object3D | null;
  wheelRear: Object3D | null;
  crank: Object3D | null;
  pedalL: Object3D | null;
  pedalR: Object3D | null;
}
type PartsRef = RefObject<BikeParts>;
type Extra = ReturnType<typeof bikeById>["extra"];

/** A classic roadster with its rider, posed every frame from the bike store. */
export function BikeModel() {
  const style = bikeById(useWardrobeStore((s) => s.bike));
  const root = useRef<Group>(null);
  const pitchGroup = useRef<Group>(null);
  const leanGroup = useRef<Group>(null);
  const parts = useRef<BikeParts>({
    steer: null,
    wheelFront: null,
    wheelRear: null,
    crank: null,
    pedalL: null,
    pedalR: null,
  });

  useEffect(() => void mat.frame.color.set(style.frame), [style]);

  // The swappable extras (basket, cans, cap) set their own shadows, as they mount later.
  useLayoutEffect(() => {
    root.current?.traverse((object) => {
      if ((object as Mesh).isMesh) object.castShadow = true;
    });
  }, []);

  useFrame(() => {
    const bike = useBikeStore.getState().telemetry;
    root.current?.position.set(bike.x, bike.y, bike.z);
    if (root.current) root.current.rotation.y = bike.heading;
    if (pitchGroup.current) pitchGroup.current.rotation.x = -bike.pitch;
    // Stopped, the bike rests tilted onto the rider's left foot.
    if (leanGroup.current) {
      leanGroup.current.rotation.z = -bike.lean - STOPPED_TILT * riderPosture.footDown;
    }
    const { steer, wheelFront, wheelRear, crank, pedalL, pedalR } = parts.current;
    // The steering assembly is tilted back by the head angle; turning it about its own Y
    // turns it about the head tube.
    if (steer) steer.rotation.y = bike.steer;
    if (wheelRear) wheelRear.rotation.x = bike.wheelAngle;
    if (wheelFront) wheelFront.rotation.x = bike.wheelAngle;
    if (crank) crank.rotation.x = bike.crankAngle;
    // Counter-rotate the pedals so they stay level as the crank turns.
    if (pedalL) pedalL.rotation.x = -bike.crankAngle;
    if (pedalR) pedalR.rotation.x = -bike.crankAngle;
  });

  return (
    <group ref={root}>
      <group ref={pitchGroup}>
        <group ref={leanGroup}>
          <ModelSlot slot="bike" fallback={<ProceduralBike parts={parts} extra={style.extra} />}>
            {(model) => <ModelBike model={model} parts={parts} extra={style.extra} />}
          </ModelSlot>
          {style.extra === "milkCans" && <MilkCans />}
          <Rider />
        </group>
      </group>
    </group>
  );
}

/** Names of the moving parts in a bike model file (see scripts/assets/prepare.mjs). */
const PART_NAMES = ["steer", "wheelFront", "wheelRear", "crank", "pedalL", "pedalR"] as const;

const findPart = (scene: Object3D, model: LoadedModel, name: string) =>
  scene.getObjectByName(model.entry.nodes?.[name] ?? name) ?? null;

function clearParts(parts: BikeParts) {
  for (const name of PART_NAMES) parts[name] = null;
}

/**
 * The bike from its model file. Its parts already sit in bike space with their pivots on the
 * real axes; materials named after BIKE_MATERIALS (frame, chrome, tire...) use the game's own.
 */
function ModelBike({ model, parts, extra }: { model: LoadedModel; parts: PartsRef; extra: Extra }) {
  const holder = useRef<Group>(null);
  const scene = useMemo(() => {
    const copy = model.gltf.scene.clone(true);
    copy.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const own = BIKE_MATERIALS[(mesh.material as Material).name as keyof typeof BIKE_MATERIALS];
      if (own) mesh.material = own;
    });
    return copy;
  }, [model]);
  const steer = findPart(scene, model, "steer");

  useLayoutEffect(() => {
    if (holder.current) applyEntryTransform(holder.current, model.entry);
    const current = parts.current;
    for (const name of PART_NAMES) current[name] = findPart(scene, model, name);
    return () => clearParts(current);
  }, [scene, model, parts]);

  return (
    <group ref={holder}>
      <primitive object={scene} />
      {steer && createPortal(<Headlamp />, steer)}
      {steer && extra === "basket" && createPortal(<Basket />, steer)}
    </group>
  );
}

/** The roadster built from primitives, used when no bike model file is listed. */
function ProceduralBike({ parts, extra }: { parts: PartsRef; extra: Extra }) {
  const steerGroup = useRef<Group>(null);
  const rearWheel = useRef<Group>(null);
  const frontWheel = useRef<Group>(null);
  const crank = useRef<Group>(null);
  const pedalLeft = useRef<Mesh>(null);
  const pedalRight = useRef<Mesh>(null);

  useLayoutEffect(() => {
    const current = parts.current;
    Object.assign(current, {
      steer: steerGroup.current,
      wheelFront: frontWheel.current,
      wheelRear: rearWheel.current,
      crank: crank.current,
      pedalL: pedalLeft.current,
      pedalR: pedalRight.current,
    });
    return () => clearParts(current);
  }, [parts]);

  return (
    <>
      <Merged>
        {/* Frame, with the double top tube typical of a roadster. */}
        <Tube from={P.bottomBracket} to={POINTS.seatPostTop} radius={0.02} />
        <Tube from={P.seatCluster} to={P.headTop} radius={0.019} />
        <Tube from={POINTS.lowerTopTubeBack} to={POINTS.lowerTopTubeFront} radius={0.016} />
        <Tube from={P.bottomBracket} to={P.headBottom} radius={0.022} />
        <Tube from={P.headBottom} to={P.headTop} radius={0.026} />
        <Tube from={POINTS.chainstayLeft} to={POINTS.rearDropoutLeft} radius={0.012} />
        <Tube from={POINTS.chainstayRight} to={POINTS.rearDropoutRight} radius={0.012} />
        <Tube from={POINTS.seatstayLeft} to={POINTS.rearDropoutLeft} radius={0.011} />
        <Tube from={POINTS.seatstayRight} to={POINTS.rearDropoutRight} radius={0.011} />

        {/* Saddle. */}
        <mesh material={mat.saddle} position={P.saddle} scale={[0.1, 0.035, 0.15]}>
          <sphereGeometry args={[1, 12, 8]} />
        </mesh>
        <Tube from={POINTS.seatPostTop} to={P.saddle} radius={0.012} material={mat.chrome} />

        {/* Rear carrier. */}
        <mesh material={mat.frame} position={[0, 0.8, -0.5]}>
          <boxGeometry args={[0.16, 0.012, 0.48]} />
        </mesh>
        <Tube from={POINTS.rackStrutLeft} to={POINTS.rearDropoutLeft} radius={0.008} />
        <Tube from={POINTS.rackStrutRight} to={POINTS.rearDropoutRight} radius={0.008} />
        <Tube from={POINTS.rackFront} to={P.seatCluster} radius={0.008} />

        {/* Chain guard. */}
        <mesh material={mat.frame} position={[-0.085, 0.31, -0.28]} rotation-x={CHAIN_GUARD_TILT}>
          <boxGeometry args={[0.01, 0.16, 0.62]} />
        </mesh>

        <group position={P.rearAxle}>
          <Mudguard startAngle={-0.15} />
          <mesh material={mat.reflector} position={[0, 0.72 - WHEEL_RADIUS, -0.25]}>
            <boxGeometry args={[0.05, 0.03, 0.01]} />
          </mesh>
        </group>
      </Merged>

      <group position={P.rearAxle}>
        <Wheel wheelRef={rearWheel} />
      </group>

      {/* Chainring, crank arms and pedals. */}
      <group ref={crank} position={P.bottomBracket}>
        <Merged>
          <mesh material={mat.chrome} position-x={-0.075} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.095, 0.095, 0.008, 24]} />
          </mesh>
          <mesh material={mat.chrome} position={[-P.pedalOffset + 0.02, -P.crankLength / 2, 0]}>
            <boxGeometry args={[0.012, P.crankLength, 0.022]} />
          </mesh>
          <mesh material={mat.chrome} position={[P.pedalOffset - 0.02, P.crankLength / 2, 0]}>
            <boxGeometry args={[0.012, P.crankLength, 0.022]} />
          </mesh>
        </Merged>
        <mesh ref={pedalRight} material={mat.rubber} position={[-P.pedalOffset, -P.crankLength, 0]}>
          <boxGeometry args={[0.09, 0.02, 0.06]} />
        </mesh>
        <mesh ref={pedalLeft} material={mat.rubber} position={[P.pedalOffset, P.crankLength, 0]}>
          <boxGeometry args={[0.09, 0.02, 0.06]} />
        </mesh>
      </group>

      {/* Steering assembly: tilted to the head tube angle, then turned by the steer angle. */}
      <group position={P.headBottom} rotation-x={-HEAD_ANGLE}>
        <group ref={steerGroup}>
          <Headlamp />
          <Merged>
            <Tube from={POINTS.forkTopLeft} to={POINTS.forkAxleLeft} radius={0.013} />
            <Tube from={POINTS.forkTopRight} to={POINTS.forkAxleRight} radius={0.013} />
            <Tube
              from={POINTS.stemBottom}
              to={POINTS.stemTop}
              radius={0.014}
              material={mat.chrome}
            />
            <Handlebar side={1} />
            <Handlebar side={-1} />
            {/* Bell, on the left of the bar. */}
            <mesh material={mat.chrome} position={[0.17, 0.4, -0.02]}>
              <sphereGeometry args={[0.028, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
            {/* Headlamp. */}
            <mesh
              material={mat.chrome}
              position={[0, 0.12, 0.06]}
              rotation-x={Math.PI / 2 + HEAD_ANGLE}
            >
              <cylinderGeometry args={[0.04, 0.03, 0.06, 12]} />
            </mesh>
            {/* Undo the head tilt so the front wheel stands upright. */}
            <group position={P.forkAxleLocal} rotation-x={HEAD_ANGLE}>
              <Mudguard startAngle={0.55} />
            </group>
          </Merged>
          <group position={P.forkAxleLocal} rotation-x={HEAD_ANGLE}>
            <Wheel wheelRef={frontWheel} />
          </group>
          {extra === "basket" && <Basket />}
        </group>
      </group>
    </>
  );
}

/** One half of the handlebar with its rubber grip. side: 1 = left, -1 = right. */
function Handlebar({ side }: { side: 1 | -1 }) {
  const bend = side === 1 ? POINTS.barBendLeft : POINTS.barBendRight;
  const grip = side === 1 ? POINTS.gripLeft : POINTS.gripRight;
  const gripEnds = useMemo(
    () => [offset(grip, 0.03 * side, 0, 0.02), offset(grip, -0.03 * side, 0, -0.06)] as const,
    [grip, side],
  );
  return (
    <>
      <Tube from={POINTS.stemTop} to={bend} radius={0.011} material={mat.chrome} />
      <Tube from={bend} to={grip} radius={0.011} material={mat.chrome} />
      <Tube from={gripEnds[0]} to={gripEnds[1]} radius={0.016} material={mat.rubber} />
    </>
  );
}
