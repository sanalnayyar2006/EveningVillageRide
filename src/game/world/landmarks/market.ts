import { mulberry32 } from "@/utils/math";
import type { GeometryBatch } from "../batch";
import { MARKET_STALLS, STALL_SIZE } from "../data/structures";
import { PALETTE } from "../worldMaterials";
import { onGround } from "../scenery/place";

/** How far stall posts reach below the ground under the stall's centre. */
const SUNK = 0.5;
const PRODUCE = ["#f08c28", "#d23c28", "#5f9a35", "#e8c840", "#9b4a6a", "#f2d7a0"];

/** Canopied stalls along the highway verge, piled with fruit and vegetables, hung with marigolds. */
export function buildMarket(b: GeometryBatch) {
  const random = mulberry32(55);
  const { w, d } = STALL_SIZE;

  for (const stall of MARKET_STALLS) {
    onGround(b, stall.x, stall.z, stall.rot, () => {
      for (const [x, z, height] of [
        [-w / 2, d / 2, 2.3],
        [w / 2, d / 2, 2.3],
        [-w / 2, -d / 2, 2.0],
        [w / 2, -d / 2, 2.0],
      ] as const) {
        // Posts are sunk into the ground, so a dip under one never leaves it hanging.
        b.box([0.07, height + SUNK, 0.07], [x, (height - SUNK) / 2, z], PALETTE.wood);
      }
      b.box([w + 0.5, 0.05, d + 0.6], [0, 2.2, 0.1], stall.canopy, [0.12, 0, 0]);
      b.box([w + 0.5, 0.25, 0.04], [0, 2.1, d / 2 + 0.42], stall.canopy);

      b.box([w - 0.2, 0.08, d * 0.62], [0, 0.82, 0.25], PALETTE.wood);
      b.box([w - 0.3, 0.78 + SUNK, 0.05], [0, (0.78 - SUNK) / 2, 0.25 + d * 0.3], PALETTE.darkWood);

      // Neat heaps of produce, one colour per heap.
      for (let heap = 0; heap < 3; heap++) {
        const colour = PRODUCE[Math.floor(random() * PRODUCE.length)] ?? "#f08c28";
        const cx = -w / 2 + 0.6 + (heap * (w - 1.2)) / 2;
        for (let i = 0; i < 7; i++) {
          const layer = i < 4 ? 0 : 1;
          const ring = layer === 0 ? i : i - 4;
          const angle = (ring / (layer === 0 ? 4 : 3)) * Math.PI * 2;
          const spread = layer === 0 ? 0.18 : 0.08;
          b.sphere(
            0.09,
            [cx + Math.cos(angle) * spread, 0.95 + layer * 0.12, 0.25 + Math.sin(angle) * spread],
            colour,
          );
        }
      }

      // A string of marigolds along the canopy edge.
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const sag = Math.sin(t * Math.PI) * 0.25;
        b.sphere(
          0.06,
          [-w / 2 + t * w, 1.95 - sag, d / 2 + 0.44],
          i % 2 ? PALETTE.saffron : "#f2c230",
        );
      }

      b.prop("prop.crate", [w / 2 - 0.3, 0, -0.4], (random() - 0.5) * 0.5, () =>
        b.box([0.5, 0.35, 0.4], [0, 0.18, 0], "#a4783f"),
      );
      b.cylinder(0.25, 0.2, 0.3, [-w / 2 + 0.4, 0.15, -0.4], "#c99a52", 10);
    });
  }
}
