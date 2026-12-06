"use client";

import { CuboidCollider, CylinderCollider, RigidBody } from "@react-three/rapier";
import { BODY_TAGS } from "@/game/core/physicsTags";
import { OBSTACLES, type Obstacle } from "./data/obstacles";
import { heightAt } from "./terrain";

function ObstacleCollider({ obstacle }: { obstacle: Obstacle }) {
  const y = (obstacle.base ?? heightAt(obstacle.x, obstacle.z)) + obstacle.h / 2;
  if (obstacle.kind === "box") {
    return (
      <CuboidCollider
        args={[obstacle.hx, obstacle.h / 2, obstacle.hz]}
        position={[obstacle.x, y, obstacle.z]}
        rotation={[0, obstacle.rot, 0]}
      />
    );
  }
  return (
    <CylinderCollider args={[obstacle.h / 2, obstacle.r]} position={[obstacle.x, y, obstacle.z]} />
  );
}

/**
 * Every solid thing in the village as Rapier colliders, generated from the
 * same OBSTACLES data the scenery is placed from.
 */
export function StaticColliders() {
  const groups = [
    { tag: undefined, obstacles: OBSTACLES.filter((o) => !o.invisible && !o.thin) },
    { tag: BODY_TAGS.invisibleBlocker, obstacles: OBSTACLES.filter((o) => o.invisible) },
    { tag: BODY_TAGS.thinProp, obstacles: OBSTACLES.filter((o) => o.thin && !o.invisible) },
  ];
  return (
    <>
      {groups.map(({ tag, obstacles }, g) => (
        <RigidBody key={g} type="fixed" colliders={false} userData={tag && { tag }}>
          {obstacles.map((obstacle, i) => (
            <ObstacleCollider key={i} obstacle={obstacle} />
          ))}
        </RigidBody>
      ))}
    </>
  );
}
