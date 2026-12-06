// Phase 3 sources: props and house parts, fitted to the size and pivot the game places them by.
// Called from prepare.mjs.
//
// Each prop-*.v1.glb (furniture, carts, and the windows, doors and shutters on houses) holds one model, turned to face +Z and scaled to the size of the
// procedural version it replaces, with its pivot where the game puts it:
//   bottom  centred in x and z, standing on y = 0 (furniture, carts, crates)
//   wall    centred in x and y, with the wall face at z = 0 and the front towards +Z (windows)
//   door    centred in x, bottom at y = 0, wall face at z = 0 (doors)
//
// building-detail.v1.png: grey wall and roof detail from the Poly Haven house textures, one
//   surface per channel (plaster, wood, stone, roof), multiplied into the painted colours.

import { join } from "node:path";
import { Document, getBounds } from "@gltf-transform/core";
import { dedup, mergeDocuments, prune } from "@gltf-transform/functions";
import { buildDetail } from "./nature.mjs";

const MEDIEVAL = "packs/medieval-village-megakit/Medieval Village MegaKit[Standard]/glTF";

/**
 * turn   radians about Y applied first, so the model faces +Z
 * fit    the axis ("x", "y" or "z", after turning) scaled to `size` metres; or `scale` per axis
 * like   take the pivot and scale from another source instead (shutters follow their window)
 * drop   materials left out (the window's own glass: the game draws dark or lit glass behind)
 */
export const PROPS = {
  "prop-charpai": {
    source: "models/charpai.v1.glb",
    turn: Math.PI / 2,
    fit: ["z", 1.9],
    pivot: "bottom",
  },
  "prop-handpump": { source: "models/handpump.v1.glb", fit: ["y", 1.3], pivot: "bottom" },
  "prop-crate": { source: `${MEDIEVAL}/Prop_Crate.gltf`, fit: ["y", 0.42], pivot: "bottom" },
  "prop-cart": {
    source: `${MEDIEVAL}/Prop_Wagon.gltf`,
    turn: Math.PI,
    fit: ["z", 4.2],
    pivot: "bottom",
  },
  "prop-window": {
    source: `${MEDIEVAL}/Window_Wide_Flat1.gltf`,
    fit: ["x", 1.12],
    pivot: "wall",
    drop: ["MI_WindowGlass"],
  },
  "prop-shutters": {
    source: `${MEDIEVAL}/WindowShutters_Wide_Flat_Open.gltf`,
    like: "prop-window",
  },
  "prop-door": {
    source: `${MEDIEVAL}/Door_1_Flat.gltf`,
    scale: [0.76, 0.91, 0.76],
    pivot: "door",
  },
};

const AXIS = { x: 0, y: 1, z: 2 };

/** Scale (per axis) and offset that put a model's bounds where its pivot wants them. */
function fitting(box, { fit, scale, pivot }) {
  const size = box.max.map((v, k) => v - box.min[k]);
  const s = scale ?? Array(3).fill(fit[1] / size[AXIS[fit[0]]]);
  const centre = box.max.map((v, k) => (v + box.min[k]) / 2);
  const anchor = {
    bottom: [centre[0], box.min[1], centre[2]],
    wall: [centre[0], centre[1], 0],
    door: [centre[0], box.min[1], 0],
  }[pivot];
  return { scale: s, offset: anchor.map((v, k) => -v * s[k]) };
}

async function loadTurned(io, src, { source, turn = 0, drop = [] }) {
  const document = await io.read(join(src, source));
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (drop.includes(primitive.getMaterial()?.getName())) primitive.dispose();
    }
  }
  const scene = document.getRoot().getDefaultScene() ?? document.getRoot().listScenes()[0];
  const turned = document
    .createNode("turned")
    .setRotation([0, Math.sin(turn / 2), 0, Math.cos(turn / 2)]);
  for (const child of scene.listChildren()) turned.addChild(child);
  scene.addChild(turned);
  return { document, turned };
}

async function buildProp(io, src, name, spec, fits) {
  const { document: source, turned } = await loadTurned(io, src, spec);
  const fit = spec.like ? fits[spec.like] : fitting(getBounds(turned), spec);
  fits[name] = fit;

  const document = new Document();
  document.createBuffer();
  const scene = document.createScene(name);
  document.getRoot().setDefaultScene(scene);
  const map = mergeDocuments(document, source);
  // The game keeps a variant's own scale but not its position, so the fit goes on a child.
  const placed = document.createNode("fit").setScale(fit.scale).setTranslation(fit.offset);
  placed.addChild(map.get(turned));
  scene.addChild(document.createNode(name).addChild(placed));

  for (const extra of document.getRoot().listScenes()) if (extra !== scene) extra.dispose();
  const [buffer, ...others] = document.getRoot().listBuffers();
  for (const accessor of document.getRoot().listAccessors()) accessor.setBuffer(buffer);
  for (const other of others) other.dispose();
  await document.transform(dedup(), prune());

  await io.write(join(src, "models", `${name}.v1.glb`), document);
  const box = getBounds(scene);
  const size = box.max.map((v, k) => (v - box.min[k]).toFixed(2)).join(" × ");
  console.log(`  + models/${name}.v1.glb  ${size} m`);
}

export async function prepareProps(io, src) {
  const fits = {};
  for (const [name, spec] of Object.entries(PROPS)) await buildProp(io, src, name, spec, fits);
  await buildDetail(src, "building-detail", [
    "house-whitewash",
    "house-wood",
    "house-stone",
    "house-slate",
  ]);
}
