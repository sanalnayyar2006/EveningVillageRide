import { heightAt } from "../terrain";
import { localToWorld } from "./geometry";
import { HOUSES, POND, STREAM, WORLD } from "./layout";
import { HOUSE_CHARPAIS, POWER_POLES, STREET_LAMPS } from "./props";
import {
  BANYAN,
  BENCHES,
  BULLOCK_CART,
  BUS_STOP,
  GATE,
  HAND_PUMP,
  HAYSTACKS,
  HOSPITAL,
  MARKET_STALLS,
  SCARECROWS,
  SCHOOL,
  STALL_SIZE,
  SUBSTATION,
  TEA_STALL,
  TEMPLE,
  TEMPLE_BELL,
  WATER_TANK,
  WELL,
  type Placement,
} from "./structures";
import { TREES } from "./vegetation";
import { FIELD_WALLS } from "./walls";

/**
 * A solid footprint on the ground. `hx`/`hz` are half-extents, `h` is the full height, and
 * `base` the height of its bottom (the ground at its centre if left out). Invisible obstacles
 * (stream banks, pond edge) block the bike but not the camera; thin ones (posts, low walls,
 * benches) block the bike, but the camera looks past them instead of jumping in close.
 */
interface Solid {
  base?: number;
  invisible?: boolean;
  thin?: boolean;
}
export type Obstacle =
  | ({ kind: "box"; x: number; z: number; hx: number; hz: number; h: number; rot: number } & Solid)
  | ({ kind: "cylinder"; x: number; z: number; r: number; h: number } & Solid);

const box = (x: number, z: number, hx: number, hz: number, h: number, rot = 0): Obstacle => ({
  kind: "box",
  x,
  z,
  hx,
  hz,
  h,
  rot,
});
const cyl = (x: number, z: number, r: number, h: number): Obstacle => ({
  kind: "cylinder",
  x,
  z,
  r,
  h,
});
const invisible = (obstacle: Obstacle): Obstacle => ({ ...obstacle, invisible: true });
const thin = (obstacle: Obstacle): Obstacle => ({ ...obstacle, thin: true });

/** A box offset from a placement in its local space (e.g. a gate pillar). */
function localBox(p: Placement, lx: number, lz: number, hx: number, hz: number, h: number) {
  const [x, z] = localToWorld(p.x, p.z, p.rot, lx, lz);
  return box(x, z, hx, hz, h, p.rot);
}

/** Invisible walls along the stream, so the bike stops on the bank instead of rolling in. */
function streamBanks(): Obstacle[] {
  const out: Obstacle[] = [];
  const points = STREAM.points;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    // A box along each straight run: local Z follows the stream, local X spans the bed.
    const rot = Math.atan2(bx - ax, bz - az);
    out.push(
      invisible(
        box((ax + bx) / 2, (az + bz) / 2, STREAM.bedHalfWidth - 1.5, length / 2 + 1, 4, rot),
      ),
    );
  }
  return out;
}

/**
 * The substation fence, as four thin walls. Each side is long enough for the ground to rise
 * and fall along it, so its wall reaches from the lowest ground to fence height above the highest.
 */
function substationFence(): Obstacle[] {
  const { w, d } = SUBSTATION;
  const sides: [number, number, number, number][] = [
    [0, -d / 2, w / 2, 0.1],
    [0, d / 2, w / 2, 0.1],
    [-w / 2, 0, 0.1, d / 2],
    [w / 2, 0, 0.1, d / 2],
  ];
  return sides.map(([lx, lz, hx, hz]) => {
    let low = Infinity;
    let high = -Infinity;
    for (let t = -1; t <= 1; t += 0.05) {
      const [x, z] = localToWorld(
        SUBSTATION.x,
        SUBSTATION.z,
        SUBSTATION.rot,
        lx + t * hx,
        lz + t * hz,
      );
      low = Math.min(low, heightAt(x, z));
      high = Math.max(high, heightAt(x, z));
    }
    return { ...localBox(SUBSTATION, lx, lz, hx, hz, high - low + 2.9), base: low - 0.5 };
  });
}

/**
 * Each stretch of field wall, from below its lower end to above its cap, so it stops the bike
 * from either side of a terrace step.
 */
function fieldWalls(): Obstacle[] {
  return FIELD_WALLS.filter((w) => inRideArea((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2)).map(
    ({ x0, z0, y0, x1, z1, y1 }) => {
      const low = Math.min(y0, y1);
      const high = Math.max(y0, y1);
      const length = Math.hypot(x1 - x0, z1 - z0);
      const rot = Math.atan2(x1 - x0, z1 - z0);
      return {
        ...box((x0 + x1) / 2, (z0 + z1) / 2, 0.2, length / 2, high - low + 0.8, rot),
        base: low - 0.3,
        thin: true,
      };
    },
  );
}

const inRideArea = (x: number, z: number) => {
  const { minX, maxX, minZ, maxZ } = WORLD.rideBounds;
  return x > minX - 4 && x < maxX + 4 && z > minZ - 4 && z < maxZ + 4;
};

/** Everything the bike can bump into, including every tree trunk inside the ride area. */
export const OBSTACLES: Obstacle[] = [
  ...HOUSES.map((h) => box(h.x, h.z, h.w / 2, h.d / 2, h.h * (h.floors ?? 1), h.rot)),
  localBox(GATE, -GATE.halfSpan, 0, GATE.pillar / 2, GATE.pillar / 2, GATE.height),
  localBox(GATE, GATE.halfSpan, 0, GATE.pillar / 2, GATE.pillar / 2, GATE.height),
  localBox(BUS_STOP, 0, -BUS_STOP.depth / 2, BUS_STOP.length / 2, 0.2, BUS_STOP.height),
  cyl(BANYAN.x, BANYAN.z, BANYAN.platformRadius, 2),
  cyl(WELL.x, WELL.z, WELL.radius, 1),
  box(TEA_STALL.x, TEA_STALL.z, TEA_STALL.w / 2, TEA_STALL.d / 2, TEA_STALL.h, TEA_STALL.rot),
  ...MARKET_STALLS.map((s) => box(s.x, s.z, STALL_SIZE.w / 2, STALL_SIZE.d / 2, 2.4, s.rot)),
  box(TEMPLE.x, TEMPLE.z, TEMPLE.plinth.w / 2, TEMPLE.plinth.d / 2, TEMPLE.spireHeight, TEMPLE.rot),
  localBox(TEMPLE_BELL, -1.2, 0, 0.2, 0.2, 3),
  localBox(TEMPLE_BELL, 1.2, 0, 0.2, 0.2, 3),
  // The school's veranda adds 2.2 m on its front side.
  localBox(SCHOOL, 0, 1.1, SCHOOL.w / 2, SCHOOL.d / 2 + 1.1, SCHOOL.h),
  box(
    HOSPITAL.x,
    HOSPITAL.z,
    HOSPITAL.w / 2,
    HOSPITAL.d / 2,
    HOSPITAL.floorHeight * 2,
    HOSPITAL.rot,
  ),
  ...[-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => {
      const [x, z] = localToWorld(
        WATER_TANK.x,
        WATER_TANK.z,
        WATER_TANK.rot,
        sx * WATER_TANK.legSpread,
        sz * WATER_TANK.legSpread,
      );
      return cyl(x, z, 0.3, 11);
    }),
  ),
  ...substationFence(),
  ...HAYSTACKS.map((h) => cyl(h.x, h.z, h.r * 0.95, 2.4)),
  box(BULLOCK_CART.x, BULLOCK_CART.z, 1.1, 2.2, 1.4, BULLOCK_CART.rot),
  // Wide enough that the bike stops at the top of the pond's sloping edge.
  invisible(cyl(POND.x, POND.z, POND.radius + 1.2, 3)),
  ...streamBanks(),
  ...TREES.filter((t) => inRideArea(t.x, t.z)).map((t) => cyl(t.x, t.z, 0.4 * t.scale, 3)),
  // Small things the bike used to ride straight through.
  ...fieldWalls(),
  ...BENCHES.map((b) => thin(box(b.x, b.z, 0.9, 0.28, 0.9, b.rot))),
  ...STREET_LAMPS.map((l) => thin(cyl(l.x, l.z, 0.14, 4.4))),
  ...POWER_POLES.filter((p) => inRideArea(p.x, p.z)).map((p) =>
    thin(box(p.x, p.z, 0.13, 0.13, 7, p.rot)),
  ),
  thin(cyl(HAND_PUMP.x, HAND_PUMP.z, 0.45, 1.2)),
  ...SCARECROWS.map((s) => thin(cyl(s.x, s.z, 0.25, 2.2))),
  ...HOUSE_CHARPAIS.map((c) => thin(box(c.x, c.z, 0.5, 0.97, 0.55, c.rot))),
];
