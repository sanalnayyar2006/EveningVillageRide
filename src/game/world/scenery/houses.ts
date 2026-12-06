import { Color, ExtrudeGeometry, Shape } from "three";
import { mulberry32 } from "@/utils/math";
import type { GeometryBatch } from "../batch";
import { HOUSES, type HouseSpec } from "../data/layout";
import { HOUSE_CHARPAIS } from "../data/props";
import { heightAt } from "../terrain";
import { PALETTE } from "../worldMaterials";
import { onGround } from "./place";

/** Top of the raised plinth every house stands on. */
export const PLINTH = 0.3;

/** A triangular prism lying along local X, for gable roofs and the wall triangles under them. */
function gable(halfDepth: number, height: number, length: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-halfDepth, 0);
  shape.lineTo(halfDepth, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const prism = new ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  prism.rotateY(Math.PI / 2);
  prism.translate(-length / 2, 0, 0);
  return prism;
}

/**
 * The window model's wood is dark, so the trim colour tinting it is lightened and brightened
 * to keep the painted frames reading as colour rather than black.
 */
const woodTint = (trim: string) =>
  new Color(trim).lerp(new Color("#ffffff"), 0.45).multiplyScalar(1.5);

/**
 * A window on a wall whose face is at `z` (centre at x, y): a trim-coloured frame with dark
 * glass, or warm light if someone's home, sometimes with its shutters open.
 */
function windowAt(
  b: GeometryBatch,
  x: number,
  y: number,
  z: number,
  rotationY: number,
  trim: string,
  lit: boolean,
  shutters = false,
) {
  b.group([x, y, z], rotationY, () => {
    const tint = woodTint(trim);
    let model = true;
    b.prop(
      "house.window",
      [0, 0, 0],
      0,
      () => {
        model = false;
        b.box([1.05, 1.15, 0.06], [0, 0, 0.03], trim);
      },
      { tint },
    );
    // Behind the model's bars, or set into the procedural frame.
    const glass = () =>
      model
        ? b.box([0.8, 0.9, 0.04], [0, 0, 0], PALETTE.windowDark)
        : b.box([0.8, 0.9, 0.08], [0, 0, 0.03], PALETTE.windowDark);
    if (lit) b.glowing(glass);
    else glass();
    // Shutters are a model-only detail.
    if (shutters) b.prop("house.shutters", [0, 0, 0], 0, () => {}, { tint });
  });
}

function flatRoof(b: GeometryBatch, house: HouseSpec, top: number, hasTank: boolean) {
  const { w, d, wall } = house;
  b.box([w + 0.3, 0.18, d + 0.3], [0, top + 0.09, 0], PALETTE.cream);
  // Low parapet around the roof edge.
  const parapet = 0.5;
  const y = top + 0.18 + parapet / 2;
  b.surface("plaster", () => {
    b.box([w + 0.3, parapet, 0.15], [0, y, d / 2 + 0.08], wall);
    b.box([w + 0.3, parapet, 0.15], [0, y, -d / 2 - 0.08], wall);
    b.box([0.15, parapet, d + 0.3], [w / 2 + 0.08, y, 0], wall);
    b.box([0.15, parapet, d + 0.3], [-w / 2 - 0.08, y, 0], wall);
  });
  // The black plastic water tank found on most village rooftops.
  if (hasTank) b.cylinder(0.55, 0.6, 0.95, [w / 4, top + 0.65, -d / 4], "#22201e", 12);
}

function tiledRoof(b: GeometryBatch, house: HouseSpec, top: number) {
  const { w, d, wall } = house;
  const rise = d * 0.32;
  b.surface("plaster", () => b.add(gable(d / 2 - 0.02, rise * 0.92, w - 0.02), [0, top, 0], wall));
  b.add(gable(d / 2 + 0.45, rise + 0.2, w + 0.6), [0, top - 0.12, 0], PALETTE.terracotta);
}

/** A charpai: the woven string cot that sits outside village homes. */
/** The charpai model's jute weave is near black in evening light; warmed and lifted, it reads as rope. */
const CHARPAI_TINT = new Color("#f2dcb0").multiplyScalar(1.6);

function charpai(b: GeometryBatch, x: number, y: number, z: number, rotationY: number) {
  b.prop(
    "prop.charpai",
    [x, y, z],
    rotationY,
    () => {
      b.box([0.95, 0.08, 1.9], [0, 0.42, 0], PALETTE.wood);
      b.box([0.85, 0.03, 1.8], [0, 0.47, 0], "#d8bd86");
      for (const [lx, lz] of [
        [-0.42, -0.9],
        [0.42, -0.9],
        [-0.42, 0.9],
        [0.42, 0.9],
      ] as const) {
        b.box([0.07, 0.42, 0.07], [lx, 0.21, lz], PALETTE.darkWood);
      }
    },
    { tint: CHARPAI_TINT },
  );
}

/** Height of a house's walls above the ground it stands on (where the roof starts). */
export const wallTop = (house: HouseSpec) => PLINTH + house.h * (house.floors ?? 1);

function buildHouse(b: GeometryBatch, house: HouseSpec, index: number) {
  const random = mulberry32(index + 101);
  const { w, d, h, wall, trim } = house;
  const floors = house.floors ?? 1;
  const top = wallTop(house);

  // The plinth extends below ground so houses on slopes never float.
  b.box([w + 0.4, PLINTH + 1, d + 0.4], [0, PLINTH / 2 - 0.5, 0], PALETTE.darkStone);
  b.surface("plaster", () => b.box([w, h * floors, d], [0, PLINTH + (h * floors) / 2, 0], wall));
  if (floors === 2) b.box([w + 0.08, 0.14, d + 0.08], [0, PLINTH + h, 0], trim);

  // Front door with a step.
  const doorX = -w * 0.2;
  b.box([1.05, 2.05, 0.1], [doorX, PLINTH + 1.03, d / 2 + 0.03], trim);
  b.prop("house.door", [doorX, PLINTH + 0.02, d / 2 + 0.085], 0, () =>
    b.box([0.85, 1.9, 0.12], [0, 0.95, -0.045], PALETTE.darkWood),
  );
  // The step reaches down into the ground, in case it falls away in front of the door.
  b.box([1.4, PLINTH + 1, 0.6], [doorX, PLINTH / 2 - 0.5, d / 2 + 0.5], PALETTE.stone);

  for (let floor = 0; floor < floors; floor++) {
    const y = PLINTH + h * floor + 1.65;
    const lit = random() < 0.35;
    const front = d / 2;
    if (floor === 0) {
      windowAt(b, w * 0.22, y, front, 0, trim, lit, random() < 0.35);
    } else {
      windowAt(b, -w * 0.22, y, front, 0, trim, lit, random() < 0.35);
      windowAt(b, w * 0.22, y, front, 0, trim, random() < 0.3, random() < 0.35);
    }
    // Side windows: each group's local +Z points out of its wall.
    b.group([w / 2, 0, 0], Math.PI / 2, () => windowAt(b, 0, y, 0, 0, trim, false));
    b.group([-w / 2, 0, 0], -Math.PI / 2, () => windowAt(b, 0, y, 0, 0, trim, false));
  }

  if (house.roof === "flat") flatRoof(b, house, top, random() < 0.6);
  else tiledRoof(b, house, top);

  // Out in front the ground may sit higher or lower than under the middle of the house.
  for (const cot of HOUSE_CHARPAIS) {
    if (cot.house !== index) continue;
    const y = heightAt(cot.x, cot.z) - heightAt(house.x, house.z);
    charpai(b, cot.local.x, y, cot.local.z, cot.local.rot);
  }
}

export function buildHouses(b: GeometryBatch) {
  HOUSES.forEach((house, index) => {
    onGround(b, house.x, house.z, house.rot, () => buildHouse(b, house, index));
  });
}
