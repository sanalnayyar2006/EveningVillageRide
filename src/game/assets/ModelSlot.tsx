"use client";

import type { ReactNode } from "react";
import type { ModelSlot as Slot } from "./manifest";
import { hasModel, useModel, type LoadedModel } from "./useAsset";

/**
 * Draws a slot from its file when the manifest lists one, otherwise the procedural fallback.
 *
 *   <ModelSlot slot="bike" fallback={<ProceduralBike />}>
 *     {(model) => <GltfBike model={model} />}
 *   </ModelSlot>
 */
export function ModelSlot({
  slot,
  fallback,
  children,
}: {
  slot: Slot;
  fallback: ReactNode;
  children: (model: LoadedModel) => ReactNode;
}) {
  return hasModel(slot) ? <Loaded slot={slot}>{children}</Loaded> : fallback;
}

function Loaded({ slot, children }: { slot: Slot; children: (model: LoadedModel) => ReactNode }) {
  return children(useModel(slot));
}
