"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AnimationMixer,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { LoadedModel } from "@/game/assets/useAsset";
import { MAX_DT } from "@/game/core/frameOrder";
import { PhoneModel } from "@/game/photography/PhoneModel";
import { outfitById } from "@/game/unlocks/unlocks";
import { useBikeStore } from "@/store/bikeStore";
import { usePhotoStore } from "@/store/photoStore";
import { useWardrobeStore } from "@/store/wardrobeStore";
import { solveTwoBone } from "@/utils/limbs";
import { BIKE_POINTS, gripPosition, pedalPosition } from "./bikeGeometry";
import {
  ELBOW_POLE_LEFT,
  ELBOW_POLE_RIGHT,
  FOOT_LIFT,
  FOOT_ON_GROUND,
  HIDE_DISTANCE,
  KNEE_POLE,
  PELVIS,
  PHONE_REACH,
  phoneHandTarget,
  riderPosture,
  updatePosture,
} from "./riderPose";
import { Topi } from "./Topi";

// A rigged character on the bike. Its clip sets the seated base pose (spine, head, hands);
// every frame the hips are put on the saddle, the torso leans towards the bars, and two-bone IK
// turns the leg and arm bones so the feet follow the pedals and the hands the grips.
//
// Bone names follow Quaternius' Universal Base Characters (Unreal-style skeleton). The IK only
// uses bone positions, so another skeleton just needs its names mapped here.

/** The looping clip that gives the seated base pose. */
const BASE_CLIP = "Driving_Loop";

const BONES = {
  hips: "pelvis",
  spine: ["spine_01", "spine_02", "spine_03"],
  neck: "neck_01",
  head: "Head",
  thighL: "thigh_l",
  shinL: "calf_l",
  footL: "foot_l",
  toeL: "ball_l",
  thighR: "thigh_r",
  shinR: "calf_r",
  footR: "foot_r",
  toeR: "ball_r",
  upperArmL: "upperarm_l",
  forearmL: "lowerarm_l",
  handL: "hand_l",
  upperArmR: "upperarm_r",
  forearmR: "lowerarm_r",
  handR: "hand_r",
} as const;

/** Forward lean of the hips-to-neck line from vertical (radians), as on an upright roadster. */
const TORSO_LEAN = 0.32;
/** Feet point this far ahead of the ankle (m), slightly toes-down on the pedals. */
const FOOT_AIM = new Vector3(0, -0.03, 0.14);
/** Share of the torso lean the neck takes back, keeping the eyes on the road. */
const HEAD_LEVEL = 0.85;
/** At the bottom of the stroke the leg is this fraction of straight, never locked. */
const LEG_REACH = 0.96;
/** Topi height above the head bone (m), straight up when the head is level. */
const TOPI_LIFT = new Vector3(0, 0.17, 0.01);

/** Which outfit colour tints which of the model's materials, by material name. */
const TINTS: { key: "kurta" | "pajama" | "scarf"; match: RegExp }[] = [
  { key: "kurta", match: /main|shirt|kurta|top|body/i },
  { key: "pajama", match: /joint|pants|trouser|pajama|legs/i },
  { key: "scarf", match: /scarf|shawl/i },
];

type Bones = Record<Exclude<keyof typeof BONES, "spine">, Object3D> & { spine: Object3D[] };

// Scratch objects, reused every frame.
const a = new Vector3();
const b = new Vector3();
const current = new Vector3();
const wanted = new Vector3();
const delta = new Quaternion();
const worldQuat = new Quaternion();
const parentQuat = new Quaternion();
const target = new Vector3();
const grip = new Vector3();
const hip = new Vector3();
const joint = new Vector3();
const end = new Vector3();
const pole = new Vector3();
const pelvis = new Vector3();
const axis = new Vector3();
const headWorld = new Vector3();
const inverse = new Matrix4();
const local = new Matrix4();
const scratchScale = new Vector3();

/** Applies a world-space rotation to a bone, keeping its parent as is. */
function rotateBoneWorld(bone: Object3D, rotation: Quaternion) {
  bone.getWorldQuaternion(worldQuat).premultiply(rotation);
  bone.parent?.getWorldQuaternion(parentQuat);
  bone.quaternion.copy(parentQuat.invert().multiply(worldQuat));
  bone.updateMatrixWorld(true);
}

/** Turns `bone` so its child points at `goal` (world space), with the smallest rotation. */
function aimBone(bone: Object3D, child: Object3D, goal: Vector3) {
  bone.getWorldPosition(a);
  child.getWorldPosition(b);
  current.subVectors(b, a).normalize();
  wanted.subVectors(goal, a).normalize();
  rotateBoneWorld(bone, delta.setFromUnitVectors(current, wanted));
}

/** Two-bone IK on real bones: root bone, middle bone, end bone, goal and pole in world space. */
function solveLimb(upper: Object3D, middle: Object3D, tip: Object3D, goal: Vector3, bend: Vector3) {
  upper.getWorldPosition(hip);
  const upperLength = hip.distanceTo(middle.getWorldPosition(a));
  const lowerLength = a.distanceTo(tip.getWorldPosition(b));
  solveTwoBone(hip, goal, upperLength, lowerLength, bend, joint, end);
  aimBone(upper, middle, joint);
  aimBone(middle, tip, end);
}

export function SkinnedRider({ model }: { model: LoadedModel }) {
  const outfit = outfitById(useWardrobeStore((s) => s.outfit));
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const phone = useRef<Group>(null);
  const topi = useRef<Group>(null);

  // The loaded scene is cached and shared, so the rider poses its own skinned copy.
  const { scene, bones, mixer, tinted, headRest } = useMemo(() => {
    const scene = cloneSkinned(model.gltf.scene);
    const find = (name: string) => {
      const bone = scene.getObjectByName(name);
      if (!bone) throw new Error(`Rider model has no bone "${name}"`);
      return bone;
    };
    const bones = Object.fromEntries(
      Object.entries(BONES).map(([key, name]) => [
        key,
        Array.isArray(name) ? name.map(find) : find(name as string),
      ]),
    ) as Bones;

    // Own materials, so outfit colours don't leak into other users of the model.
    const tinted: { key: (typeof TINTS)[number]["key"]; material: MeshStandardMaterial }[] = [];
    scene.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      // Bones move the skin far from its bind-pose bounds, so never cull it.
      mesh.frustumCulled = false;
      const material = (mesh.material as MeshStandardMaterial).clone();
      mesh.material = material;
      const tint = TINTS.find((t) => t.match.test(material.name));
      if (tint) tinted.push({ key: tint.key, material });
    });

    // The head's rest turn, so the topi can follow the head whatever way its bone axes point.
    scene.updateMatrixWorld(true);
    const headRest = bones.head.getWorldQuaternion(new Quaternion()).invert();

    const mixer = new AnimationMixer(scene);
    const clip = model.gltf.animations.find((c) => c.name === BASE_CLIP);
    if (clip) mixer.clipAction(clip).play();
    return { scene, bones, mixer, tinted, headRest };
  }, [model]);

  useEffect(() => {
    for (const { key, material } of tinted) material.color.set(outfit[key]);
  }, [outfit, tinted]);

  useEffect(() => () => void mixer.stopAllAction(), [mixer]);

  useFrame((state, frameDelta) => {
    const root = group.current;
    const fit = body.current;
    if (!root || !fit) return;
    const dt = Math.min(frameDelta, MAX_DT);
    const { crankAngle, steer, speed, pitch, pedaling } = useBikeStore.getState().telemetry;
    const { raise } = usePhotoStore.getState().rig;
    const bodyShift = updatePosture(dt, { crankAngle, speed, pitch, pedaling });
    const { footDown } = riderPosture;

    // 1. Base pose from the clip.
    mixer.update(dt);

    // 2. Sit the hips on the saddle: move the model so its hip bone lands on the pelvis point.
    fit.scale.setScalar(model.entry.scale ?? 1);
    fit.rotation.set(0, model.entry.rotationY ?? 0, 0);
    fit.position.set(0, 0, 0);
    fit.updateMatrixWorld(true);
    root.worldToLocal(bones.hips.getWorldPosition(a));
    fit.position.copy(pelvis.copy(PELVIS).add(bodyShift)).sub(a);
    fit.updateMatrixWorld(true);
    // Like setting the saddle to the rider: sit lower if the legs can't reach the bottom pedal.
    root.worldToLocal(bones.thighL.getWorldPosition(a));
    const legLength =
      bones.thighL.getWorldPosition(b).distanceTo(bones.shinL.getWorldPosition(joint)) +
      joint.distanceTo(bones.footL.getWorldPosition(end));
    const lowest = BIKE_POINTS.bottomBracket.y - BIKE_POINTS.crankLength + FOOT_LIFT;
    const ahead = BIKE_POINTS.bottomBracket.z - a.z;
    const reach = legLength * LEG_REACH;
    const highestHip = lowest + Math.sqrt(Math.max(reach ** 2 - ahead ** 2, 0));
    if (a.y > highestHip) {
      fit.position.y -= a.y - highestHip;
      fit.updateMatrixWorld(true);
    }

    // 3. Lean the torso forward, spread over the spine bones, about the bike's sideways axis.
    root.worldToLocal(bones.hips.getWorldPosition(a));
    root.worldToLocal(bones.neck.getWorldPosition(b));
    const leanNow = Math.atan2(b.z - a.z, b.y - a.y);
    axis.set(1, 0, 0).transformDirection(root.matrixWorld);
    const lean = TORSO_LEAN - leanNow;
    for (const bone of bones.spine) {
      rotateBoneWorld(bone, delta.setFromAxisAngle(axis, lean / bones.spine.length));
    }
    // Lift the head back up so the rider looks down the road, not at the front wheel.
    rotateBoneWorld(bones.neck, delta.setFromAxisAngle(axis, -lean * HEAD_LEVEL));

    // 4. Legs: feet on the pedals, or the left foot down on the road when stopped.
    pole.copy(KNEE_POLE).transformDirection(root.matrixWorld);
    for (const side of [1, -1] as const) {
      const [thigh, shin, foot, toe] =
        side === 1
          ? [bones.thighL, bones.shinL, bones.footL, bones.toeL]
          : [bones.thighR, bones.shinR, bones.footR, bones.toeR];
      pedalPosition(crankAngle, side, target).y += FOOT_LIFT;
      if (side === 1) target.lerp(FOOT_ON_GROUND, footDown);
      root.localToWorld(target);
      solveLimb(thigh, shin, foot, target, pole);
      // Point the foot forward along the bike.
      root.worldToLocal(foot.getWorldPosition(a)).add(FOOT_AIM);
      aimBone(foot, toe, root.localToWorld(a));
    }

    // 5. Arms: left hand on its grip; right hand on its grip or holding up the phone.
    gripPosition(steer, 1, target);
    pole.copy(ELBOW_POLE_LEFT).transformDirection(root.matrixWorld);
    solveLimb(bones.upperArmL, bones.forearmL, bones.handL, root.localToWorld(target), pole);
    phoneHandTarget(raise, gripPosition(steer, -1, grip), bodyShift, target);
    pole.copy(ELBOW_POLE_RIGHT).transformDirection(root.matrixWorld);
    solveLimb(bones.upperArmR, bones.forearmR, bones.handR, root.localToWorld(target), pole);

    // 6. Look into turns.
    axis.set(0, 1, 0).transformDirection(root.matrixWorld);
    rotateBoneWorld(bones.head, delta.setFromAxisAngle(axis, steer * 0.7));

    if (phone.current) {
      // The phone appears once the hand is in the pocket.
      phone.current.visible = raise > 0.4;
      root.worldToLocal(bones.handR.getWorldPosition(a));
      phone.current.position.copy(a).add(PHONE_REACH.grip);
    }

    if (topi.current) {
      // Turn with the head from its rest pose, then sit on top of it.
      inverse.copy(root.matrixWorld).invert();
      local.multiplyMatrices(inverse, bones.head.matrixWorld);
      local.decompose(topi.current.position, topi.current.quaternion, scratchScale);
      topi.current.quaternion.multiply(headRest);
      topi.current.position.add(a.copy(TOPI_LIFT).applyQuaternion(topi.current.quaternion));
    }

    bones.head.getWorldPosition(headWorld);
    root.visible = raise === 0 || state.camera.position.distanceTo(headWorld) > HIDE_DISTANCE;
  });

  return (
    <group ref={group}>
      <group ref={body}>
        <primitive object={scene} />
      </group>
      {outfit.topi && (
        <group ref={topi}>
          <Topi />
        </group>
      )}
      <PhoneModel ref={phone} />
    </group>
  );
}
