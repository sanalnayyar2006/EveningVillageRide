import { heightAt, isInWater, roadEdgeDistance } from "../terrain";
import { FIELDS } from "./layout";

/** Length of one stretch of wall; short enough to follow the ground. */
const WALL_STEP = 2.4;

/** One straight stretch of a field's dry-stone wall, with the ground height at each end. */
export interface WallPiece {
  x0: number;
  z0: number;
  y0: number;
  x1: number;
  z1: number;
  y1: number;
}

/**
 * The knee-high stone walls round every field, cut into short stretches that follow the
 * ground, and broken wherever a road or water crosses them. The scenery draws these and the
 * physics blocks the bike with them.
 */
export const FIELD_WALLS: WallPiece[] = FIELDS.flatMap(({ polygon }) =>
  polygon.flatMap(([ax, az], i) => {
    const [bx, bz] = polygon[(i + 1) % polygon.length]!;
    const pieces = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / WALL_STEP));
    const out: WallPiece[] = [];
    for (let p = 0; p < pieces; p++) {
      const x0 = ax + ((bx - ax) * p) / pieces;
      const z0 = az + ((bz - az) * p) / pieces;
      const x1 = ax + ((bx - ax) * (p + 1)) / pieces;
      const z1 = az + ((bz - az) * (p + 1)) / pieces;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      if (roadEdgeDistance(mx, mz) < 0.8 || isInWater(mx, mz)) continue;
      out.push({ x0, z0, y0: heightAt(x0, z0), x1, z1, y1: heightAt(x1, z1) });
    }
    return out;
  }),
);
