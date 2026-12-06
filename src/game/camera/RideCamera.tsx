"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { useMemo, useRef } from "react";
import { PerspectiveCamera, Vector3 } from "three";
import { BIKE_CONFIG } from "@/game/bike/bikeConfig";
import { FRAME_ORDER, MAX_DT } from "@/game/core/frameOrder";
import { input } from "@/game/core/input/InputManager";
import { groundHeight } from "@/game/world/groundQueries";
import { useBikeStore, type BikeTelemetry } from "@/store/bikeStore";
import { usePlayerStore } from "@/store/playerStore";
import { useSettingsStore } from "@/store/settingsStore";
import { angleDelta, clamp, damp } from "@/utils/math";
import { RIDE_CAMERA as CAM } from "./cameraConfig";
import { castCameraRay, type RapierRay, type RapierWorld } from "./cameraRay";

interface Orbit {
  /** Where the camera currently sits around the bike (lags behind `heading + yawOffset`). */
  yaw: number;
  /** How far the player has dragged the view away from straight behind. */
  yawOffset: number;
  pitch: number;
  /** Distance the player chose with the scroll wheel. */
  preferredDistance: number;
  /** Actual distance this frame, shortened when scenery is in the way. */
  distance: number;
  /** Extra pitch (radians) while a wall behind would push the camera too close. */
  lift: number;
}

function applyLookInput(orbit: Orbit) {
  const { dx, dy } = input.consumeLook();
  const wheel = input.consumeWheel();
  const { lookSensitivity, invertY } = useSettingsStore.getState();
  const radiansPerPixel = CAM.dragSensitivity * lookSensitivity;

  orbit.yawOffset -= dx * radiansPerPixel;
  orbit.pitch = clamp(
    orbit.pitch + dy * radiansPerPixel * (invertY ? -1 : 1),
    CAM.pitch.min,
    CAM.pitch.max,
  );
  orbit.preferredDistance = clamp(
    orbit.preferredDistance + wheel * CAM.distance.wheelStep,
    CAM.distance.min,
    CAM.distance.max,
  );
}

/** Drift back behind the rider once they stop looking around. */
function recenter(orbit: Orbit, bike: BikeTelemetry, dt: number) {
  const idle = !input.isDragging && input.msSinceLook() > CAM.recenterDelayMs;
  if (!idle || Math.abs(bike.speed) < CAM.recenterMinSpeed) return;
  orbit.yawOffset += angleDelta(orbit.yawOffset, 0) * damp(CAM.recenterRate, dt);
  orbit.pitch += (CAM.pitch.default - orbit.pitch) * damp(CAM.recenterRate * 0.6, dt);
}

/** How far the camera can sit along `direction` before scenery blocks the view. */
function unobstructedDistance(
  world: RapierWorld,
  ray: RapierRay,
  from: Vector3,
  direction: Vector3,
  wanted: number,
): number {
  const hit = castCameraRay(world, ray, from, direction, wanted + CAM.collisionPadding);
  if (hit === null) return wanted;
  return Math.max(CAM.minCollisionDistance, hit - CAM.collisionPadding);
}

/** Points `out` from the pivot towards the camera, for an orbit yaw and pitch. */
function orbitDirection(out: Vector3, yaw: number, pitch: number) {
  return out.set(
    -Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
}

/**
 * The extra pitch the camera needs to keep a comfortable distance from the rider: none in the
 * open, and over a wall or fence behind, the first step up that clears it (or, failing that,
 * the one that gets furthest back).
 */
function wantedLift(
  world: RapierWorld,
  ray: RapierRay,
  pivot: Vector3,
  scratch: Vector3,
  view: Orbit,
): number {
  const wanted = Math.min(view.preferredDistance, CAM.comfortDistance);
  const at = (lift: number) =>
    unobstructedDistance(
      world,
      ray,
      pivot,
      orbitDirection(scratch, view.yaw, Math.min(view.pitch + lift, CAM.maxLiftedPitch)),
      wanted,
    );
  let best = 0;
  let bestDistance = at(0);
  if (bestDistance >= wanted) return 0;
  for (const lift of CAM.liftSteps) {
    const distance = at(lift);
    if (distance >= wanted) return lift;
    if (distance > bestDistance + 0.1) {
      best = lift;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Third-person follow camera. It lags behind turns, orbits on mouse drag,
 * zooms with the wheel, recenters by itself and never clips into scenery.
 */
export function RideCamera() {
  const camera = useThree((state) => state.camera);
  const { world, rapier } = useRapier();
  const orbit = useRef<Orbit | null>(null);
  const seenTeleports = useRef(0);
  // The camera's own smoothed pose. Kept separate from `camera` because the
  // photo camera may blend over it later in the frame.
  const smoothed = useMemo(() => ({ position: new Vector3(), fov: CAM.baseFov }), []);
  const ray = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const vec = useMemo(
    () => ({
      pivot: new Vector3(),
      direction: new Vector3(),
      position: new Vector3(),
      lookAt: new Vector3(),
    }),
    [],
  );

  useFrame((_, frameDelta) => {
    const dt = Math.min(frameDelta, MAX_DT);
    const { telemetry: bike, teleportCount } = useBikeStore.getState();
    // After a teleport, start over behind the bike instead of gliding across the map.
    if (teleportCount !== seenTeleports.current) {
      seenTeleports.current = teleportCount;
      orbit.current = null;
    }
    const firstFrame = orbit.current === null;
    orbit.current ??= {
      yaw: bike.heading,
      yawOffset: 0,
      pitch: CAM.pitch.default,
      preferredDistance: CAM.distance.default,
      distance: CAM.distance.default,
      lift: 0,
    };
    const view = orbit.current;

    // Off the bike (phone out, album open) the look input belongs to someone else.
    if (usePlayerStore.getState().state === "cycling") applyLookInput(view);
    recenter(view, bike, dt);

    // The orbit trails the bike's heading; this lag is what makes turns feel smooth.
    const targetYaw = bike.heading + view.yawOffset;
    const follow = input.isDragging ? CAM.dragYawFollow : CAM.yawFollow;
    view.yaw += angleDelta(view.yaw, targetYaw) * damp(follow, dt);

    vec.pivot.set(bike.x, bike.y + CAM.targetHeight, bike.z);
    const lift = wantedLift(world, ray, vec.pivot, vec.direction, view);
    view.lift += (lift - view.lift) * damp(lift > view.lift ? CAM.liftRise : CAM.liftFall, dt);
    orbitDirection(
      vec.direction,
      view.yaw,
      Math.min(view.pitch + view.lift, Math.max(view.pitch, CAM.maxLiftedPitch)),
    );

    // Lifted over a wall, stay close above the rider: further out along a steep line the
    // camera would end up high over the roofs, or inside them.
    const liftedDistance = Math.min(view.preferredDistance, CAM.comfortDistance);
    const reach =
      view.preferredDistance +
      (liftedDistance - view.preferredDistance) * clamp(view.lift / CAM.liftSteps[0], 0, 1);
    // Snap in immediately when blocked, ease back out afterwards.
    const allowed = unobstructedDistance(world, ray, vec.pivot, vec.direction, reach);
    view.distance =
      allowed < view.distance
        ? allowed
        : view.distance + (allowed - view.distance) * damp(CAM.distanceRecover, dt);

    vec.position.copy(vec.pivot).addScaledVector(vec.direction, view.distance);
    vec.position.y = Math.max(
      vec.position.y,
      groundHeight(vec.position.x, vec.position.z) + CAM.groundClearance,
    );
    if (firstFrame) smoothed.position.copy(vec.position);
    else smoothed.position.lerp(vec.position, damp(CAM.positionFollow, dt));
    camera.position.copy(smoothed.position);

    const lead = bike.speed * CAM.lookAhead;
    vec.lookAt.set(
      bike.x + Math.sin(bike.heading) * lead,
      bike.y + CAM.lookHeight,
      bike.z + Math.cos(bike.heading) * lead,
    );
    camera.lookAt(vec.lookAt);

    const speedRatio = clamp(bike.speed / BIKE_CONFIG.maxSpeed, 0, 1);
    const fov = CAM.baseFov + CAM.speedFov * speedRatio;
    smoothed.fov += (fov - smoothed.fov) * damp(CAM.fovResponse, dt);
    if (camera instanceof PerspectiveCamera && Math.abs(camera.fov - smoothed.fov) > 0.001) {
      camera.fov = smoothed.fov;
      camera.updateProjectionMatrix();
    }
  }, FRAME_ORDER.camera);

  return null;
}
