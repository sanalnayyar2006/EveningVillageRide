// Phase 2 sources: vegetation models and ground detail textures, built into assets-src/ for
// `pnpm assets` to optimise. Called from prepare.mjs.
//
// nature-*.v1.glb: Quaternius' Stylized Nature MegaKit plants, one file per vegetation slot.
//   Each top-level node of a file is one variant, scaled to the slot's height with its base at
//   the origin; the game spreads its instances across the variants.
//
// terrain-detail.v1.png, road-detail.v1.png: grey surface detail from the Poly Haven ground
//   textures, one texture per channel. The game multiplies the painted ground colour by it, so
//   the traced fields and paths keep their colours and only gain texture.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { Document, getBounds } from "@gltf-transform/core";
import { dedup, mergeDocuments, prune } from "@gltf-transform/functions";
import sharp from "sharp";

const MEGAKIT = "packs/stylized-nature-megakit/glTF";

/**
 * Vegetation slots: which MegaKit plants are variants of each, and how tall (m) one is at
 * instance scale 1. The heights match the procedural shapes they replace.
 */
export const NATURE = {
  "nature-tree-round": { height: 6, variants: ["CommonTree_5", "CommonTree_3", "CommonTree_2"] },
  "nature-tree-tall": { height: 8, variants: ["Pine_3", "Pine_4", "Pine_1"] },
  // Undergrowth is lit like the ground it stands in (upNormals): thin upright blades lit from
  // the side go dark against the low evening sun.
  "nature-grass": {
    height: 0.5,
    variants: ["Grass_Common_Short", "Grass_Wispy_Short"],
    upNormals: true,
  },
  "nature-flowers": {
    height: 0.45,
    variants: ["Flower_3_Group", "Flower_4_Group"],
    upNormals: true,
  },
};

/** Darkest a vertex gets from the file's vertex shade (see softenShade). */
const SHADE_FLOOR = 0.55;

/**
 * The MegaKit's vertex colours are a 0 (root) to 1 (tip) mask meant for wind shaders, which
 * three.js multiplies into the colour, leaving grass nearly black. Rescaled, it stays as a
 * gentle darkening towards the root.
 */
function softenShade(primitive) {
  const colors = primitive.getAttribute("COLOR_0");
  if (!colors) return;
  const element = [];
  const out = new Float32Array(colors.getCount() * 4);
  for (let i = 0; i < colors.getCount(); i++) {
    colors.getElement(i, element);
    for (let k = 0; k < 3; k++) out[i * 4 + k] = SHADE_FLOOR + (1 - SHADE_FLOOR) * element[k];
    out[i * 4 + 3] = 1;
  }
  colors.setType("VEC4").setNormalized(false).setArray(out);
}

function pointUp(primitive) {
  const normals = primitive.getAttribute("NORMAL");
  if (!normals) return;
  const out = new Float32Array(normals.getCount() * 3);
  for (let i = 0; i < normals.getCount(); i++) out[i * 3 + 1] = 1;
  normals.setNormalized(false).setArray(out);
}

async function buildNatureSlot(io, src, file, { height, variants, upNormals = false }) {
  const document = new Document();
  document.createBuffer();
  const scene = document.createScene(file);
  document.getRoot().setDefaultScene(scene);

  for (const name of variants) {
    const source = await io.read(join(src, MEGAKIT, `${name}.gltf`));
    // Normal maps cost a texture per material and barely show on stylized bark.
    for (const material of source.getRoot().listMaterials()) material.setNormalTexture(null);
    for (const mesh of source.getRoot().listMeshes()) {
      for (const primitive of mesh.listPrimitives()) {
        softenShade(primitive);
        if (upNormals) pointUp(primitive);
      }
    }

    const map = mergeDocuments(document, source);
    const sourceScene = source.getRoot().getDefaultScene() ?? source.getRoot().listScenes()[0];
    const variant = document.createNode(name);
    for (const child of sourceScene.listChildren()) variant.addChild(map.get(child));
    scene.addChild(variant);

    // Uniform scale to the slot's height. The roots dip a little below 0, which is kept:
    // it buries the trunk base on sloping ground.
    const box = getBounds(variant);
    variant.setScale(Array(3).fill(height / (box.max[1] - Math.max(box.min[1], 0))));
  }

  // mergeDocuments brings each source's scene and buffer along; keep only ours.
  for (const extra of document.getRoot().listScenes()) if (extra !== scene) extra.dispose();
  const [buffer, ...others] = document.getRoot().listBuffers();
  for (const accessor of document.getRoot().listAccessors()) accessor.setBuffer(buffer);
  for (const other of others) other.dispose();
  await document.transform(dedup(), prune());

  await io.write(join(src, "models", `${file}.v1.glb`), document);
  console.log(`  + models/${file}.v1.glb  (${variants.join(", ")})`);
}

/** Detail textures, one source per RGBA channel. */
const DETAIL = {
  "terrain-detail": ["terrain-grass", "terrain-soil", "terrain-earth", "terrain-riverbed"],
  "road-detail": ["road-asphalt", "road-dirt", "terrain-rock", "terrain-gravel"],
};
const DETAIL_SIZE = 512;
/** Spread of the grey values round mid-grey, in standard deviations of each source. */
const DETAIL_CONTRAST = 0.17;

/**
 * One grey channel from a tiling colour texture: shrunk with a little blur for a painterly
 * softness, then evened out so every channel averages mid-grey with the same contrast.
 * The source is tiled 3×3 before resizing so the blur wraps and the result still tiles.
 */
async function detailChannel(path) {
  const { width } = await sharp(path).metadata();
  const tile = await sharp(path).greyscale().toBuffer();
  const big = DETAIL_SIZE * 3;
  const grey = await sharp({
    create: { width: width * 3, height: width * 3, channels: 3, background: "#000" },
  })
    .composite(
      [0, 1, 2].flatMap((i) =>
        [0, 1, 2].map((j) => ({ input: tile, left: i * width, top: j * width })),
      ),
    )
    .png()
    .toBuffer();
  const { data } = await sharp(grey)
    .resize(big, big)
    .blur(1.1)
    .extract({ left: DETAIL_SIZE, top: DETAIL_SIZE, width: DETAIL_SIZE, height: DETAIL_SIZE })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let mean = 0;
  for (const v of data) mean += v;
  mean /= data.length;
  let variance = 0;
  for (const v of data) variance += (v - mean) ** 2;
  const std = Math.sqrt(variance / data.length) || 1;
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const v = 0.5 + (DETAIL_CONTRAST * (data[i] - mean)) / std;
    out[i] = Math.round(255 * Math.min(1, Math.max(0.04, v)));
  }
  return out;
}

export async function buildDetail(src, file, channels) {
  const greys = await Promise.all(
    channels.map((c) => detailChannel(join(src, "textures", `${c}-color.jpg`))),
  );
  const rgba = Buffer.alloc(DETAIL_SIZE * DETAIL_SIZE * 4);
  for (let i = 0; i < DETAIL_SIZE * DETAIL_SIZE; i++) {
    for (let c = 0; c < 4; c++) rgba[i * 4 + c] = greys[c][i];
  }
  await sharp(rgba, { raw: { width: DETAIL_SIZE, height: DETAIL_SIZE, channels: 4 } })
    .png()
    .toFile(join(src, "textures", `${file}.v1.png`));
  console.log(`  + textures/${file}.v1.png  (${channels.join(", ")})`);
}

export async function prepareNature(io, src) {
  const megakit = await readdir(join(src, MEGAKIT)).catch(() => null);
  if (!megakit) {
    console.log(
      `  ! ${MEGAKIT} is missing: download the Stylized Nature MegaKit (pnpm assets:fetch)`,
    );
  } else {
    for (const [file, slot] of Object.entries(NATURE)) await buildNatureSlot(io, src, file, slot);
  }
  for (const [file, channels] of Object.entries(DETAIL)) await buildDetail(src, file, channels);
}
