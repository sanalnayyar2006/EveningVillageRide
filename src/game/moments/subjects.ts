import { heightAt } from "@/game/world/terrain";
import type { MomentId } from "./moments";

/** Something a photo can be of: a point in the world and roughly how big it is (m). */
export interface Subject {
  x: number;
  y: number;
  z: number;
  /** Half the subject's visible size, used to judge how much of the photo it fills. */
  radius: number;
  /**
   * How far its own solid body reaches from the centre, so the line-of-sight
   * check stops there instead of finding the subject in its own way.
   * Defaults to most of `radius`.
   */
  solid?: number;
}

/** Lists where a moment's subjects are right now; `eye` is the camera position. */
export type SubjectSource = (eye: { x: number; y: number; z: number }) => Subject[];

const sources = new Map<MomentId, Set<SubjectSource>>();

/**
 * Lets the system that owns a subject (the train, the cows, the kites) say
 * where it is, without the photo judge knowing how any of them work.
 * Returns a function that removes the source again.
 */
export function provideSubjects(moment: MomentId, source: SubjectSource): () => void {
  let set = sources.get(moment);
  if (!set) {
    set = new Set();
    sources.set(moment, set);
  }
  set.add(source);
  return () => set.delete(source);
}

export function subjectsOf(moment: MomentId, eye: { x: number; y: number; z: number }): Subject[] {
  const set = sources.get(moment);
  if (!set) return [];
  return [...set].flatMap((source) => source(eye));
}

interface Tagged {
  x: number;
  z: number;
  activity: string;
  photo?: { moment: MomentId; during?: string };
}

/**
 * The people or animals tagged as `moment`'s subject, wherever they are and
 * only while they're doing what the moment is about (pouring, sitting…).
 * `height` is the middle of the body above the ground.
 */
export function taggedSubjects(
  agents: readonly Tagged[],
  moment: MomentId,
  height: number,
  radius: number,
): Subject[] {
  return agents
    .filter((a) => a.photo?.moment === moment && (!a.photo.during || a.activity === a.photo.during))
    .map((a) => ({ x: a.x, y: heightAt(a.x, a.z) + height, z: a.z, radius }));
}
