import type { GeometryBatch } from "../batch";
import { localToWorld } from "../data/geometry";
import { SUBSTATION } from "../data/structures";
import { heightAt } from "../terrain";
import { PALETTE } from "../worldMaterials";
import { onGround } from "../scenery/place";

const STEEL = "#a7adb0";
const PORCELAIN = "#8a5a3c";
const FENCE_HEIGHT = 2.4;
const POST_SPACING = 3;
/** Gantry rows across the yard, in local Z, and how many bays each spans. */
const GANTRY_ROWS = [-8, 6, 20] as const;
const BAYS = 6;

/**
 * The yard is too big to stand at one height, so each part stands on its own patch of ground:
 * `rise` is the ground at a point of the yard (local space) above the ground at its centre.
 */
const CENTRE_GROUND = heightAt(SUBSTATION.x, SUBSTATION.z);
const rise = (lx: number, lz: number) =>
  heightAt(...localToWorld(SUBSTATION.x, SUBSTATION.z, SUBSTATION.rot, lx, lz)) - CENTRE_GROUND;

/** How far posts, legs and plinths reach into the ground, so a dip never shows a gap. */
const FOOTING = 0.4;

/** A lattice-steel gantry: two towers joined by a beam, with insulators hanging from it. */
function gantry(b: GeometryBatch, z: number, span: number) {
  const height = 10;
  const top = Math.max(rise(-span / 2, z), rise(span / 2, z)) + height;
  for (const side of [-1, 1]) {
    const x = (side * span) / 2;
    const foot = rise(x, z) - FOOTING;
    for (const [dx, dz] of [
      [-0.4, -0.4],
      [0.4, -0.4],
      [0.4, 0.4],
      [-0.4, 0.4],
    ] as const) {
      b.beam([x + dx * 1.6, foot, z + dz * 1.6], [x + dx * 0.5, top, z + dz * 0.5], 0.09, STEEL);
    }
    for (let y = foot + FOOTING + 1.5; y < top; y += 2) {
      b.beam([x - 0.5, y, z], [x + 0.5, y + 1.5, z], 0.05, STEEL);
    }
  }
  b.beam([-span / 2, top, z], [span / 2, top, z], 0.35, STEEL);
  for (let i = 0; i < BAYS; i++) {
    const x = -span / 2 + (span * (i + 0.5)) / BAYS;
    b.cylinder(0.12, 0.12, 1.4, [x, top - 0.9, z], PORCELAIN, 6);
  }
}

/** A transformer: a grey tank with cooling fins and three bushings on top, on a concrete pad. */
function transformer(b: GeometryBatch, x: number, z: number) {
  const y = rise(x, z);
  b.box([3.2, 0.3 + FOOTING, 2.4], [x, y + (0.3 - FOOTING) / 2, z], PALETTE.stone);
  b.box([2.6, 2.6, 1.8], [x, y + 1.6, z], "#7d8a83");
  for (const side of [-1, 1]) b.box([2.4, 2, 0.3], [x, y + 1.5, z + side * 1.05], "#6c7872");
  for (const dx of [-0.8, 0, 0.8]) b.cylinder(0.1, 0.14, 1.1, [x + dx, y + 3.4, z], PORCELAIN, 6);
}

/** The fenced 220 kV yard south of the highway, with its control building. */
export function buildSubstation(b: GeometryBatch) {
  const { w, d, building } = SUBSTATION;
  onGround(b, SUBSTATION.x, SUBSTATION.z, SUBSTATION.rot, () => {
    // Chain-link fence: posts with rails between each pair, every post on its own ground.
    const corners: [number, number][] = [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [w / 2, d / 2],
      [-w / 2, d / 2],
    ];
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % 4]!;
      const posts = Math.round(Math.hypot(bx - ax, bz - az) / POST_SPACING);
      let previous: [number, number, number] | null = null;
      for (let p = 0; p <= posts; p++) {
        const x = ax + ((bx - ax) * p) / posts;
        const z = az + ((bz - az) * p) / posts;
        const y = rise(x, z);
        const tall = FENCE_HEIGHT + FOOTING;
        b.box([0.1, tall, 0.1], [x, y + FENCE_HEIGHT - tall / 2, z], PALETTE.iron);
        if (previous) {
          const [px, py, pz] = previous;
          b.beam(
            [px, py + FENCE_HEIGHT - 0.05, pz],
            [x, y + FENCE_HEIGHT - 0.05, z],
            0.05,
            PALETTE.iron,
          );
          b.beam([px, py + 0.1, pz], [x, y + 0.1, z], 0.05, PALETTE.iron);
        }
        previous = [x, y, z];
      }
    });

    // Control building with a blue tin roof, on a plinth that meets the lowest corner.
    const floor = rise(building.x, building.z);
    const lowest = Math.min(
      ...[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) =>
          rise(building.x + (sx * building.w) / 2, building.z + (sz * building.d) / 2),
        ),
      ),
    );
    const plinth = floor - lowest + FOOTING;
    b.box(
      [building.w + 0.3, plinth, building.d + 0.3],
      [building.x, floor - plinth / 2 + 0.02, building.z],
      PALETTE.darkStone,
    );
    b.box(
      [building.w, building.h, building.d],
      [building.x, floor + building.h / 2, building.z],
      PALETTE.cream,
    );
    b.box(
      [building.w + 0.8, 0.15, building.d + 0.8],
      [building.x, floor + building.h + 0.3, building.z],
      "#4f7fae",
      [0.08, 0, 0],
    );
    for (let i = 0; i < 4; i++) {
      const x = building.x - building.w / 2 + 3 + i * 4.5;
      b.box(
        [1.4, 1.1, 0.08],
        [x, floor + 2.6, building.z + building.d / 2 + 0.03],
        PALETTE.windowDark,
      );
    }

    for (const z of GANTRY_ROWS) gantry(b, z, w * 0.6);
    for (let i = 0; i < 4; i++) transformer(b, -w * 0.25 + i * (w * 0.17), 13);
  });
}

/** Warning board on the north fence, facing the highway, in the yard's local space. */
export const SUBSTATION_SIGN: [number, number, number] = [
  0,
  rise(0, -SUBSTATION.d / 2) + 1.6,
  -SUBSTATION.d / 2 - 0.08,
];
