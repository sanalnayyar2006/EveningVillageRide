import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { ambient } from "@/game/ambient/ambientState";
import { PHOTO_CONFIG } from "@/game/photography/photoConfig";
import { eveningKind } from "@/store/eveningStore";
import { isOnNow, MOMENTS, type Moment, type MomentId } from "./moments";
import { subjectsOf, type Subject } from "./subjects";

export type Stars = 0 | 1 | 2 | 3;

/** How well a photo caught one moment. Zero stars: in view, but it doesn't count yet. */
export interface MomentScore {
  id: MomentId;
  stars: Stars;
  /** What went right, in plain words. */
  praise: string[];
  /** What would make it better, most useful first. */
  tips: string[];
  /** How far from the middle of the photo it sits (0 centre, 1 edge): what you aimed at wins a tie. */
  offCentre: number;
  /** False if something solid is between the camera and the subject. */
  visible: boolean;
}

/** True if something solid lies along `direction` from `from` within `distance`. */
export type BlockedTest = (from: Vector3, direction: Vector3, distance: number) => boolean;

/** Light that earns the third star: the first part of the ride, and the end of it. */
const GOLDEN_UNTIL = 0.35;
const BLUE_FROM = 0.7;
/** How close (in half-frames) the subject must sit to the centre or a third line's crossing. */
const COMPOSED_WITHIN = 0.18;
/** Filling more than this of the frame cuts the subject off. */
const TOO_CLOSE = 1.25;
/** Smaller than this fraction of `size.min`, it's just a speck: not worth a tip. */
const NOTICEABLE = 0.4;

const GUIDES: readonly [number, number][] = [
  [0, 0],
  [-1 / 3, -1 / 3],
  [1 / 3, -1 / 3],
  [-1 / 3, 1 / 3],
  [1 / 3, 1 / 3],
];

const tmp = { point: new Vector3(), direction: new Vector3(), forward: new Vector3() };

/** The photo is the centred 16:9 crop of the view: how much of each screen axis it keeps. */
function photoCrop(camera: PerspectiveCamera) {
  const aspect = PHOTO_CONFIG.capture.aspect;
  const keepX = camera.aspect > aspect ? aspect / camera.aspect : 1;
  const keepY = camera.aspect > aspect ? 1 : camera.aspect / aspect;
  const halfHeight = Math.atan(Math.tan(MathUtils.degToRad(camera.fov) / 2) * keepY);
  return { keepX, keepY, verticalFov: halfHeight * 2 };
}

function lightNote(p: number): { good: boolean; note: string } {
  if (p < GOLDEN_UNTIL) return { good: true, note: "Golden light" };
  if (p >= BLUE_FROM) return { good: true, note: "Blue-hour light" };
  return { good: false, note: "The light is flat now; it gets better towards dusk" };
}

function scoreSubject(
  moment: Moment,
  subject: Subject,
  camera: PerspectiveCamera,
  crop: ReturnType<typeof photoCrop>,
  blocked: BlockedTest,
): MomentScore | null {
  const eye = camera.position;
  const toSubject = tmp.direction.set(subject.x, subject.y, subject.z).sub(eye);
  const distance = toSubject.length();
  camera.getWorldDirection(tmp.forward);
  if (distance < 0.1 || toSubject.dot(tmp.forward) <= 0) return null;

  // Where it lands in the photo, -1..1 across each axis.
  const ndc = tmp.point.set(subject.x, subject.y, subject.z).project(camera);
  const u = ndc.x / crop.keepX;
  const v = ndc.y / crop.keepY;
  if (Math.abs(u) > 1 || Math.abs(v) > 1) return null;

  const size = (2 * Math.atan(subject.radius / distance)) / crop.verticalFov;
  if (size < moment.size.min * NOTICEABLE) return null;

  const id = moment.id;
  const offCentre = Math.min(1, Math.hypot(u, v));
  toSubject.divideScalar(distance);
  if (
    !moment.distant &&
    blocked(eye, toSubject, distance - (subject.solid ?? subject.radius * 0.7))
  ) {
    return {
      id,
      stars: 0,
      praise: [],
      tips: ["Something's in the way"],
      offCentre,
      visible: false,
    };
  }
  if (size < moment.size.min) {
    return { id, stars: 0, praise: [], tips: ["Get closer, or zoom in"], offCentre, visible: true };
  }

  const praise: string[] = [];
  const tips: string[] = [];
  let stars: Stars = 1;
  const filled = size >= moment.size.good && size <= TOO_CLOSE;
  if (filled) stars = 2;

  const composed = GUIDES.some(([gx, gy]) => Math.hypot(u - gx, v - gy) < COMPOSED_WITHIN);
  const light = lightNote(ambient.dayProgress);
  if (filled && composed && light.good) stars = 3;

  if (filled && moment.size.good > 0) praise.push("Fills the frame");
  if (composed) praise.push("Nicely framed");
  if (light.good) praise.push(light.note);
  if (size > TOO_CLOSE) tips.push("Too close: zoom out to fit it in");
  else if (!filled) tips.push("Get closer, or zoom in");
  if (!composed) tips.push("Try it in the centre, or on a third");
  if (!light.good) tips.push(light.note);
  return { id, stars, praise, tips, offCentre, visible: true };
}

/** More stars first; between equals, the one nearer the middle of the frame. */
const byMerit = (a: MomentScore, b: MomentScore) => b.stars - a.stars || a.offCentre - b.offCentre;

/**
 * What the player is aiming at: whatever they can see nearest the middle of
 * the frame; something hidden only if nothing in view is a moment.
 */
export const aimedAt = (scores: readonly MomentScore[]): MomentScore | undefined =>
  [...scores].sort((a, b) => Number(b.visible) - Number(a.visible) || a.offCentre - b.offCentre)[0];

/**
 * Judges what the camera sees right now against every moment that is on
 * tonight, at this time of evening. `camera` must be where the photo is taken from, with
 * its matrices current. Best first; moments not in view are left out.
 */
export function judgeView(camera: PerspectiveCamera, blocked: BlockedTest): MomentScore[] {
  camera.updateMatrixWorld();
  const crop = photoCrop(camera);
  const scores: MomentScore[] = [];
  const evening = eveningKind();
  for (const moment of MOMENTS) {
    if (!isOnNow(moment, evening, ambient.dayProgress)) continue;
    let best: MomentScore | null = null;
    for (const subject of subjectsOf(moment.id, camera.position)) {
      const score = scoreSubject(moment, subject, camera, crop, blocked);
      if (score && (!best || byMerit(score, best) < 0)) best = score;
    }
    if (best) scores.push(best);
  }
  return scores.sort(byMerit);
}
