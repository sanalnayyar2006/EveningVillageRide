import { Vector3 } from "three";
import { PHOTO_CONFIG } from "@/game/photography/photoConfig";
import { BIKE_POINTS } from "./bikeGeometry";
import { damp, smoothstep } from "@/utils/math";

// Posture shared by both riders (the skinned model and the procedural fallback), in bike space:
// origin on the ground under the pedals, +Z forward, +Y up, +X towards the rider's left.

/** Where the rider's hips sit on the saddle. */
export const PELVIS = BIKE_POINTS.saddle.clone().add(new Vector3(0, 0.04, -0.005));
/** Shorthand for a point relative to the hips. */
const fromPelvis = (x: number, y: number, z: number) => PELVIS.clone().add(new Vector3(x, y, z));

// Directions the knees and elbows bend towards.
export const KNEE_POLE = new Vector3(0, 0.4, 1);
export const ELBOW_POLE_LEFT = new Vector3(0.7, -1, -0.4);
export const ELBOW_POLE_RIGHT = new Vector3(-0.7, -1, -0.4);

/** Where the right hand goes to take the phone out, and where it holds it up to frame a shot. */
export const PHONE_REACH = {
  pocket: fromPelvis(-0.21, -0.07, 0.1),
  hold: fromPelvis(-0.09, 0.55, 0.54),
  /** From the hand to the middle of the phone, which is held by its right edge. */
  grip: new Vector3(0.06, 0.015, 0.012),
};
/** Hide the rider once the camera is this close (m) to their head, so it never ends up inside it. */
export const HIDE_DISTANCE = 0.9;

/** Feet sit slightly above the pedal axle. */
export const FOOT_LIFT = 0.045;

/**
 * How the body shifts (bike space, m) out of the saddle. Standing: up and over
 * the cranks. Stopped: forward off the saddle, astride the top tube.
 */
const STANDING = new Vector3(0, 0.07, 0.12);
const STOPPED = new Vector3(0, -0.13, 0.17);
/** Side-to-side rock while standing on the pedals (m). */
const STANDING_SWAY = 0.035;
/** Climbs steeper than this (radians) get the rider out of the saddle. */
const CLIMB_PITCH = 0.05;
/** Pulling away below this speed (m/s) is done standing too. */
const PULL_AWAY_SPEED = 1.8;
/** Below this speed (m/s) the left foot comes off the pedal and down to the road. */
const STOP_SPEED = 0.3;
/** Where the left foot rests on the road, in bike space. */
export const FOOT_ON_GROUND = new Vector3(0.36, 0.05, 0.0);
/** How far the stopped bike tilts onto that foot (radians). */
export const STOPPED_TILT = 0.15;
/** How quickly the rider settles into a new posture (per second). */
const POSTURE_RATE = 4;

/** Shared with BikeModel, which tilts the bike onto the rider's foot. 0..1 each. */
export const riderPosture = { standing: 0, footDown: 0 };

const bodyShift = new Vector3();

interface PostureInput {
  crankAngle: number;
  speed: number;
  pitch: number;
  pedaling: boolean;
}

/**
 * Settles the rider towards standing (climbing, pulling away) or foot-down (stopped) and
 * returns how far the upper body is shifted from the saddle. Call once per frame.
 */
export function updatePosture(dt: number, bike: PostureInput): Vector3 {
  const climbing =
    bike.pedaling && (bike.pitch > CLIMB_PITCH || Math.abs(bike.speed) < PULL_AWAY_SPEED);
  const stopped = !bike.pedaling && Math.abs(bike.speed) < STOP_SPEED;
  const settle = damp(POSTURE_RATE, dt);
  riderPosture.standing += ((climbing ? 1 : 0) - riderPosture.standing) * settle;
  riderPosture.footDown += ((stopped ? 1 : 0) - riderPosture.footDown) * settle;
  const { standing, footDown } = riderPosture;
  bodyShift.copy(STANDING).multiplyScalar(standing).addScaledVector(STOPPED, footDown);
  // Rock towards whichever pedal is pushing down.
  bodyShift.x += Math.cos(bike.crankAngle) * STANDING_SWAY * standing;
  return bodyShift;
}

/**
 * The rider's eyes in bike space (heading not applied), following the body as
 * it slides off the saddle and the bike tilts onto the foot. Used by the phone camera.
 */
export function riderEye(out: Vector3): Vector3 {
  const { footDown } = riderPosture;
  const tilt = STOPPED_TILT * footDown;
  const height = PHOTO_CONFIG.eye.height + STOPPED.y * footDown;
  return out.set(
    height * Math.sin(tilt),
    height * Math.cos(tilt),
    PHOTO_CONFIG.eye.forward + STOPPED.z * footDown,
  );
}

const phoneTarget = new Vector3();

/** Right-hand target for phone `raise` 0..1: handlebar → pocket → up in front of the face. */
export function phoneHandTarget(
  raise: number,
  handlebar: Vector3,
  shift: Vector3,
  out: Vector3,
): Vector3 {
  const toPocket = smoothstep(0, 0.4, raise);
  const toFace = smoothstep(0.4, 1, raise);
  out.lerpVectors(handlebar, phoneTarget.copy(PHONE_REACH.pocket).add(shift), toPocket);
  return out.lerp(phoneTarget.copy(PHONE_REACH.hold).add(shift), toFace);
}
