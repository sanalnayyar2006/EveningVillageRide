import type { useRapier } from "@react-three/rapier";
import type { Vector3 } from "three";
import { CAMERA_IGNORED_TAGS } from "@/game/core/physicsTags";
import { groundHeight } from "@/game/world/groundQueries";

export type RapierWorld = ReturnType<typeof useRapier>["world"];
export type RapierRay = InstanceType<ReturnType<typeof useRapier>["rapier"]["Ray"]>;

/**
 * Distance along `direction` to the first collider the camera can't see
 * through, or null if nothing is hit within `maxDistance`. `direction` must be
 * normalised. The bike and invisible blockers are ignored.
 */
export function castCameraRay(
  world: RapierWorld,
  ray: RapierRay,
  from: Vector3,
  direction: Vector3,
  maxDistance: number,
): number | null {
  ray.origin = { x: from.x, y: from.y, z: from.z };
  ray.dir = { x: direction.x, y: direction.y, z: direction.z };
  const hit = world.castRay(
    ray,
    maxDistance,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    (collider) => {
      const tag = (collider.parent()?.userData as { tag?: string } | undefined)?.tag;
      return !collider.isSensor() && !(tag && CAMERA_IGNORED_TAGS.has(tag));
    },
  );
  return hit ? hit.timeOfImpact : null;
}

/** Step (m) used to find where the view ray meets the ground. */
const GROUND_STEP = 0.75;

/** Height of the ray above the terrain at distance `d`; negative once it is underground. */
const clearance = (from: Vector3, direction: Vector3, d: number) =>
  from.y + direction.y * d - groundHeight(from.x + direction.x * d, from.z + direction.z * d);

/** Where the view ray meets the terrain, or null if it doesn't within `maxDistance`. */
export function groundHitDistance(
  from: Vector3,
  direction: Vector3,
  maxDistance: number,
): number | null {
  for (let d = GROUND_STEP; d <= maxDistance; d += GROUND_STEP) {
    if (clearance(from, direction, d) >= 0) continue;
    // Crossed the ground in the last step; narrow it down.
    let above = d - GROUND_STEP;
    let below = d;
    for (let i = 0; i < 6; i++) {
      const mid = (above + below) / 2;
      if (clearance(from, direction, mid) < 0) below = mid;
      else above = mid;
    }
    return (above + below) / 2;
  }
  return null;
}
