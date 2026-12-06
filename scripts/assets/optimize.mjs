#!/usr/bin/env node
// Optimises raw downloads in assets-src/ into small, web-ready files in public/assets/.
//
//   assets-src/models/*.glb|gltf  ->  public/assets/models/*.glb   (meshopt, WebP textures)
//   assets-src/textures/*.png|jpg ->  public/assets/textures/*.webp
//   assets-src/env/*.hdr          ->  public/assets/env/*.hdr      (copied as is)
//
// Usage: pnpm assets [--simplify] [--texture-size=N] [name-filter]
//   --simplify        also reduce triangle counts (off by default: it can damage hero models)
//   --texture-size=N  longest side (px) of textures inside models (default 1024; 512 suits props)
//
// Files are skipped when the output is newer than the source. Other formats (FBX, OBJ, .blend)
// should be exported to glTF from Blender first.

import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  meshopt,
  prune,
  resample,
  simplify,
  textureCompress,
  weld,
} from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = resolve(import.meta.dirname, "../..");
const SRC = join(ROOT, "assets-src");
const OUT = join(ROOT, "public/assets");

/** Longest texture side (px) inside models, and for standalone tiling textures. */
const textureSizeArg = process.argv.find((a) => a.startsWith("--texture-size="));
const MODEL_TEXTURE_SIZE = textureSizeArg ? Number(textureSizeArg.split("=")[1]) : 1024;
const TILE_TEXTURE_SIZE = 1024;
/** Above these, a warning is printed (see the budgets in the asset plan). */
const BUDGET = { modelBytes: 3_000_000, modelTriangles: 30_000, textureBytes: 600_000 };

const args = process.argv.slice(2);
const doSimplify = args.includes("--simplify");
const filter = args.find((a) => !a.startsWith("--"));

const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
const warnings = [];

async function list(dir, extensions) {
  try {
    const names = await readdir(dir);
    return names
      .filter((n) => extensions.includes(extname(n).toLowerCase()))
      .filter((n) => !filter || n.includes(filter))
      .map((n) => join(dir, n));
  } catch {
    return [];
  }
}

async function isFresh(source, output) {
  try {
    const [s, o] = await Promise.all([stat(source), stat(output)]);
    return o.mtimeMs >= s.mtimeMs;
  } catch {
    return false;
  }
}

/** Triangles across every mesh, counted once per mesh (instances aren't multiplied). */
function triangleCount(document) {
  let triangles = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== 4) continue; // TRIANGLES only
      const indices = primitive.getIndices();
      const count = indices ? indices.getCount() : primitive.getAttribute("POSITION")?.getCount();
      triangles += Math.floor((count ?? 0) / 3);
    }
  }
  return triangles;
}

/**
 * Quantisation (inside meshopt) folds a scale and offset into each mesh's node. On a named part
 * such as "wheelFront" that would move its pivot off the axle, so each named mesh node hands its
 * mesh to an unnamed child first, and the correction lands there instead.
 */
function protectPivots() {
  return (document) => {
    for (const node of document.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || !node.getName() || node.getSkin()) continue;
      node.addChild(document.createNode("").setMesh(mesh)).setMesh(null);
    }
  };
}

async function optimiseModel(io, source) {
  const name = basename(source, extname(source));
  const output = join(OUT, "models", `${name}.glb`);
  if (await isFresh(source, output)) return console.log(`  = ${name}.glb (up to date)`);

  const document = await io.read(source);
  const before = triangleCount(document);
  await document.transform(
    dedup(),
    // Empty nodes stay: they mark attachment points such as a hand or the saddle.
    prune({ keepLeaves: true }),
    resample(),
    weld(),
    ...(doSimplify ? [simplify({ simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.001 })] : []),
    textureCompress({
      encoder: sharp,
      targetFormat: "webp",
      resize: [MODEL_TEXTURE_SIZE, MODEL_TEXTURE_SIZE],
    }),
    protectPivots(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  await io.write(output, document);

  const { size } = await stat(output);
  const after = triangleCount(document);
  console.log(`  + ${name}.glb  ${kb(size)}  ~${after} triangles (was ~${before})`);
  if (size > BUDGET.modelBytes) warnings.push(`${name}.glb is ${kb(size)}`);
  if (after > BUDGET.modelTriangles) warnings.push(`${name}.glb has ~${after} triangles`);
}

async function optimiseTexture(source) {
  const name = basename(source, extname(source));
  const output = join(OUT, "textures", `${name}.webp`);
  if (await isFresh(source, output)) return console.log(`  = ${name}.webp (up to date)`);

  await sharp(source)
    .resize(TILE_TEXTURE_SIZE, TILE_TEXTURE_SIZE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(output);
  const { size } = await stat(output);
  console.log(`  + ${name}.webp  ${kb(size)}`);
  if (size > BUDGET.textureBytes) warnings.push(`${name}.webp is ${kb(size)}`);
}

async function main() {
  await Promise.all(
    ["models", "textures", "env"].map((d) => mkdir(join(OUT, d), { recursive: true })),
  );
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
  });

  const models = await list(join(SRC, "models"), [".glb", ".gltf"]);
  const textures = await list(join(SRC, "textures"), [".png", ".jpg", ".jpeg", ".webp"]);
  const envs = await list(join(SRC, "env"), [".hdr"]);

  if (!models.length && !textures.length && !envs.length) {
    console.log(`Nothing to do: put raw files in assets-src/{models,textures,env}/`);
    return;
  }

  if (models.length) console.log("Models");
  for (const m of models) await optimiseModel(io, m);
  if (textures.length) console.log("Textures");
  for (const t of textures) await optimiseTexture(t);
  if (envs.length) console.log("Environment maps");
  for (const e of envs) {
    await copyFile(e, join(OUT, "env", basename(e)));
    console.log(`  + ${basename(e)}  ${kb((await stat(e)).size)}`);
  }

  if (warnings.length) {
    console.log("\nOver budget:");
    for (const w of warnings) console.log(`  ! ${w}`);
  }
  console.log(
    "\nNext: list new files in src/game/assets/manifest.ts and credit them in CREDITS.md.",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
