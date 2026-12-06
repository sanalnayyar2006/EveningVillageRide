import type { GeometryBatch } from "../batch";
import { POLE_HEIGHT, POWER_POLES, STREET_LAMPS, WIRE_OFFSETS } from "../data/props";
import { BENCHES, HAND_PUMP, WELL } from "../data/structures";
import { PALETTE } from "../worldMaterials";
import { onGround } from "./place";

function bench(b: GeometryBatch) {
  b.box([1.7, 0.07, 0.45], [0, 0.45, 0], PALETTE.wood);
  b.box([1.7, 0.35, 0.05], [0, 0.72, -0.21], PALETTE.wood, [-0.15, 0, 0]);
  for (const x of [-0.75, 0.75]) {
    b.box([0.07, 0.45, 0.4], [x, 0.225, 0], PALETTE.darkWood);
  }
}

function well(b: GeometryBatch) {
  b.cylinder(WELL.radius, WELL.radius + 0.1, 0.85, [0, 0.42, 0], PALETTE.stone, 18);
  b.cylinder(WELL.radius + 0.04, WELL.radius + 0.04, 0.1, [0, 0.88, 0], PALETTE.whitewash, 18);
  b.cylinder(WELL.radius - 0.2, WELL.radius - 0.2, 0.02, [0, 0.8, 0], "#1d2a2a", 18);
  for (const x of [-WELL.radius, WELL.radius]) b.box([0.14, 1.9, 0.14], [x, 1.3, 0], PALETTE.wood);
  b.beam([-WELL.radius, 2.2, 0], [WELL.radius, 2.2, 0], 0.1, PALETTE.wood);
  b.cylinder(0.12, 0.12, 0.12, [0, 2.2, 0], PALETTE.iron, 10, [0, 0, Math.PI / 2]);
  b.cylinder(0.12, 0.09, 0.22, [0.5, 1.02, 0.4], PALETTE.tin, 10);
}

function handPump(b: GeometryBatch) {
  b.box([0.8, 0.12, 0.8], [0, 0.06, 0], PALETTE.stone);
  b.cylinder(0.09, 0.11, 0.95, [0, 0.55, 0], "#3b5f78", 10);
  b.cylinder(0.04, 0.04, 0.35, [0.18, 0.75, 0], "#3b5f78", 6, [0, 0, Math.PI / 2 + 0.35]);
  b.beam([0, 1.05, 0], [-0.7, 1.25, 0], 0.05, "#3b5f78");
}

/** A street lamp whose arm reaches 1.1 m along local +Z, over the road. */
function streetLamp(b: GeometryBatch) {
  b.cylinder(0.06, 0.09, 4.4, [0, 2.2, 0], PALETTE.iron, 8);
  b.beam([0, 4.2, 0], [0, 4.35, 1.1], 0.06, PALETTE.iron);
  b.box([0.25, 0.12, 0.35], [0, 4.32, 1.1], PALETTE.iron);
  b.glowing(() => b.sphere(0.12, [0, 4.2, 1.1], "#ffffff"));
}

/** A concrete pole; the crossbar runs along local X, across the line. */
function powerPole(b: GeometryBatch) {
  b.box([0.22, POLE_HEIGHT, 0.22], [0, POLE_HEIGHT / 2, 0], "#b7b0a2");
  b.box([1.4, 0.1, 0.12], [0, POLE_HEIGHT - 0.3, 0], PALETTE.iron);
  for (const x of WIRE_OFFSETS)
    b.cylinder(0.04, 0.05, 0.12, [x, POLE_HEIGHT - 0.2, 0], "#e8e2d4", 6);
}

export function buildProps(b: GeometryBatch) {
  for (const spot of BENCHES) onGround(b, spot.x, spot.z, spot.rot, () => bench(b));
  onGround(b, WELL.x, WELL.z, WELL.rot, () => well(b));
  onGround(b, HAND_PUMP.x, HAND_PUMP.z, HAND_PUMP.rot, () =>
    b.prop("prop.handpump", [0, 0, 0], 0, () => handPump(b)),
  );
  for (const lamp of STREET_LAMPS) onGround(b, lamp.x, lamp.z, lamp.rot, () => streetLamp(b));
  for (const pole of POWER_POLES) onGround(b, pole.x, pole.z, pole.rot, () => powerPole(b));
}
