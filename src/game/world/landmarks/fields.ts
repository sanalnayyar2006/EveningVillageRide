import { mulberry32 } from "@/utils/math";
import type { GeometryBatch } from "../batch";
import { BULLOCK_CART, HAYSTACKS, SCARECROWS } from "../data/structures";
import { PALETTE } from "../worldMaterials";
import { FIELD_WALLS } from "../data/walls";
import { onGround } from "../scenery/place";

/** Dry-stone walls along the field edges, haystacks, scarecrows and a resting bullock cart. Crops are in Crops.tsx. */
export function buildFields(b: GeometryBatch) {
  buildWalls(b);

  for (const stack of HAYSTACKS) {
    onGround(b, stack.x, stack.z, 0, () => {
      b.cylinder(stack.r, stack.r * 1.05, 1.3, [0, 0.65, 0], PALETTE.hay, 14);
      b.cone(stack.r * 1.08, 1.6, [0, 2.1, 0], "#cfa84e", 14);
      b.cylinder(0.04, 0.04, 0.6, [0, 3, 0], PALETTE.wood, 4);
    });
  }

  for (const [i, scarecrow] of SCARECROWS.entries()) {
    onGround(b, scarecrow.x, scarecrow.z, i * 0.8, () => {
      b.cylinder(0.04, 0.05, 2.2, [0, 1.1, 0], PALETTE.wood, 5);
      b.beam([-0.7, 1.55, 0], [0.7, 1.55, 0], 0.05, PALETTE.wood);
      b.box([0.6, 0.7, 0.25], [0, 1.4, 0], i === 0 ? "#a9442d" : "#3f6a8a");
      b.sphere(0.2, [0, 2.0, 0], PALETTE.terracotta);
      b.cone(0.32, 0.25, [0, 2.24, 0], PALETTE.hay, 10);
    });
  }

  buildBullockCart(b);
}

/** The field walls: a footing course along the lower side of each stretch, a cap course above. */
function buildWalls(b: GeometryBatch) {
  for (const { x0, z0, y0, x1, z1, y1 } of FIELD_WALLS) {
    // Walls hold up the terrace edge, so they reach down to the lower side.
    const low = Math.min(y0, y1);
    const high = Math.max(y0, y1);
    b.beam([x0, low + 0.15, z0], [x1, low + 0.15, z1], 0.32, PALETTE.darkStone);
    b.beam([x0, high + 0.35, z0], [x1, high + 0.35, z1], 0.26, PALETTE.stone);
  }
}

function buildBullockCart(b: GeometryBatch) {
  const random = mulberry32(9);
  onGround(b, BULLOCK_CART.x, BULLOCK_CART.z, BULLOCK_CART.rot, () =>
    b.prop("prop.cart", [0, 0, 0.6], 0, () => proceduralCart(b, random)),
  );
}

function proceduralCart(b: GeometryBatch, random: () => number) {
  b.group([0, 0, -0.6], 0, () => {
    b.box([1.5, 0.12, 2.4], [0, 1.0, 0], PALETTE.wood);
    for (const side of [-1, 1]) b.box([0.08, 0.35, 2.4], [side * 0.72, 1.2, 0], PALETTE.darkWood);
    for (const side of [-1, 1]) {
      const x = side * 0.9;
      b.cylinder(0.75, 0.75, 0.1, [x, 0.75, -0.2], PALETTE.darkWood, 18, [0, 0, Math.PI / 2]);
      b.cylinder(0.6, 0.6, 0.12, [x, 0.75, -0.2], PALETTE.wood, 18, [0, 0, Math.PI / 2]);
      b.cylinder(0.12, 0.12, 0.2, [x, 0.75, -0.2], PALETTE.iron, 8, [0, 0, Math.PI / 2]);
    }
    // Shafts resting on the ground where the bullocks would be yoked.
    b.beam([-0.4, 1.0, 1.2], [-0.25, 0.15, 3.2], 0.1, PALETTE.wood);
    b.beam([0.4, 1.0, 1.2], [0.25, 0.15, 3.2], 0.1, PALETTE.wood);
    b.beam([-0.9, 0.3, 2.9], [0.9, 0.3, 2.9], 0.12, PALETTE.wood);
    for (let i = 0; i < 4; i++) {
      b.blob(
        0.35,
        [(random() - 0.5) * 0.8, 1.3, (random() - 0.5) * 1.6],
        PALETTE.hay,
        [1, 0.55, 1],
      );
    }
  });
}
