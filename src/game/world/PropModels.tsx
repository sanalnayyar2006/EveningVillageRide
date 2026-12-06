"use client";

import { useEffect, useMemo } from "react";
import type { ModelSlot } from "@/game/assets/manifest";
import { useModels } from "@/game/assets/useAsset";
import type { PropPlacement } from "./batch";
import { DetailCells, type DetailGroup } from "./DetailCells";
import { createDetailGroup } from "./instancing";
import { modelVariants, variantAt } from "./modelShapes";

/** Every slot the scenery builders can place (GeometryBatch.prop). */
const PROP_SLOTS = [
  "prop.charpai",
  "prop.cart",
  "prop.crate",
  "prop.handpump",
  "house.window",
  "house.door",
  "house.shutters",
] as const satisfies readonly ModelSlot[];

/** Beyond this distance (m) a prop isn't drawn; small house parts vanish sooner. */
const DRAW_DISTANCE: Partial<Record<ModelSlot, number>> = {
  "house.window": 120,
  "house.door": 120,
  "house.shutters": 90,
  "prop.crate": 80,
};
const DEFAULT_DRAW_DISTANCE = 160;
/** Parts flat against a wall: their shadow adds nothing but another draw call per cell. */
const NO_SHADOW = new Set<ModelSlot>(["house.window", "house.door", "house.shutters"]);
/** Props are small and few per area, so large cells keep the draw calls down. */
const CELL_SIZE = 110;

/**
 * Draws the model props the scenery builders placed, instanced per slot and split into cells
 * so off-screen and distant ones are skipped. Only slots with a file in the manifest are ever
 * placed; the others were built procedurally into the scenery meshes instead.
 */
export function PropModels({ placements }: { placements: Map<ModelSlot, PropPlacement[]> }) {
  const models = useModels(PROP_SLOTS);

  const groups = useMemo(() => {
    const groups: DetailGroup[] = [];
    for (const slot of PROP_SLOTS) {
      const model = models[slot];
      const spots = placements.get(slot);
      if (!model || !spots?.length) continue;
      const variants = modelVariants(model, "solid");
      const distance = DRAW_DISTANCE[slot] ?? DEFAULT_DRAW_DISTANCE;
      variants.forEach((near, v) => {
        const mine =
          variants.length === 1
            ? spots
            : spots.filter((s) => variantAt(s.x, s.z, variants.length) === v);
        if (!mine.length) return;
        groups.push(
          createDetailGroup(
            {
              name: `${slot}:${v}`,
              near,
              far: null,
              castShadow: !NO_SHADOW.has(slot),
              farFrom: distance,
              hideFrom: distance,
            },
            mine,
            CELL_SIZE,
          ),
        );
      });
    }
    return groups;
  }, [models, placements]);

  useEffect(
    () => () => {
      for (const group of groups) {
        for (const cell of group.cells) for (const mesh of cell.near) mesh.geometry.dispose();
      }
    },
    [groups],
  );

  return <DetailCells groups={groups} />;
}
