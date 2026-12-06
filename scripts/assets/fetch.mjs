#!/usr/bin/env node
// Downloads the picked assets (scripts/assets/sources.mjs) into assets-src/.
//
// Usage: pnpm assets:fetch [name-filter] [--how=polypizza|polyhaven|url|freesound|sketchfab]
//   Sketchfab models need a token: run `pnpm assets:sketchfab`, which asks for it.
//
// Files already on disk are skipped, so it is safe to run again. Packs that can only be
// downloaded in a browser are listed at the end with where to unzip them.

import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { SOURCES } from "./sources.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const SRC = join(ROOT, "assets-src");
const UA = { "User-Agent": "Mozilla/5.0 (asset fetch script)" };
const TOKEN = process.env.SKETCHFAB_TOKEN;
const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith("--how="))?.slice(6);
const filter = args.find((a) => !a.startsWith("--"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) =>
  access(p).then(
    () => true,
    () => false,
  );

/** fetch with retries: poly.pizza rate-limits and sometimes drops connections. */
async function get(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { ...UA, ...headers }, redirect: "follow" }).catch(
      (error) => ({ ok: false, status: error.message }),
    );
    if (res.ok) return res;
    const retry = res.status === 429 || typeof res.status !== "number" || res.status >= 500;
    if (!retry || attempt >= 5) throw new Error(`${res.status} for ${url}`);
    await sleep(2000 * 2 ** attempt);
  }
}
const json = async (url, headers) => (await get(url, headers)).json();
const text = async (url) => (await get(url)).text();

async function save(rel, url, headers) {
  const path = join(SRC, rel);
  await mkdir(dirname(path), { recursive: true });
  const res = await get(url, headers);
  await writeFile(path, Buffer.from(await res.arrayBuffer()));
}

/** Downloads a zipped glTF (scene.gltf + bin + textures) and writes it as a single GLB. */
async function gltfZipToGlb(url, rel) {
  const dir = await mkdtemp(join(tmpdir(), "sketchfab-"));
  try {
    const zip = join(dir, "model.zip");
    await writeFile(zip, Buffer.from(await (await get(url)).arrayBuffer()));
    await promisify(execFile)("unzip", ["-q", "-o", zip, "-d", join(dir, "x")]);
    const entries = await readdir(join(dir, "x"), { recursive: true });
    const gltf = entries.find((e) => e.endsWith(".gltf"));
    if (!gltf) throw new Error("no .gltf inside the zip");
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const out = join(SRC, rel);
    await mkdir(dirname(out), { recursive: true });
    await io.write(out, await io.read(join(dir, "x", gltf)));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const fetchers = {
  async polypizza(s) {
    const html = await text(`https://poly.pizza/m/${s.id}`);
    const uuid = html.match(/static\.poly\.pizza\/([0-9a-f-]{36})\.glb/)?.[1];
    if (!uuid) throw new Error("no GLB link on the poly.pizza page");
    await save(s.file, `https://static.poly.pizza/${uuid}.glb`);
    return [s.file];
  },

  async polyhaven(s) {
    const files = await json(`https://api.polyhaven.com/files/${s.id}`);
    if (s.kind === "hdri") {
      await save(s.file, files.hdri["1k"].hdr.url);
      return [s.file];
    }
    const out = [];
    for (const [map, suffix] of [
      ["Diffuse", "color"],
      ["nor_gl", "normal"],
    ]) {
      const url = files[map]?.["1k"]?.jpg?.url;
      if (!url) continue;
      const rel = `${s.file}-${suffix}.jpg`;
      if (!(await exists(join(SRC, rel)))) await save(rel, url);
      out.push(rel);
    }
    return out;
  },

  async url(s) {
    await save(s.file, s.url);
    return [s.file];
  },

  async freesound(s) {
    const html = await text(`https://freesound.org/s/${s.id}/`);
    let preview = html.match(/property="og:audio" content="([^"]+)"/)?.[1];
    if (!preview) throw new Error("no preview on the Freesound page");
    preview = preview.slice(preview.lastIndexOf("https://")).replace("-lq.mp3", "-hq.mp3");
    await save(s.file, preview);
    return [s.file];
  },

  async sketchfab(s) {
    if (!TOKEN) return "token";
    const auth = { Authorization: `Token ${TOKEN}` };
    const links = await json(`https://api.sketchfab.com/v3/models/${s.id}/download`, auth);
    if (links.glb?.url) {
      await save(s.file, links.glb.url);
      return [s.file];
    }
    if (!links.gltf?.url) throw new Error("no glTF or GLB download offered");
    // Some models only offer a zipped glTF: unzip it and pack it into one GLB.
    await gltfZipToGlb(links.gltf.url, s.file);
    return [s.file];
  },
};

const done = [];
const skipped = [];
const failed = [];
const needToken = [];
const manual = [];

for (const s of SOURCES) {
  const label = s.file ?? s.into;
  if (filter && !label.includes(filter) && !s.name.includes(filter)) continue;
  if (only && s.how !== only) continue;
  if (s.how === "manual") {
    const has = await exists(join(SRC, s.into));
    manual.push(
      `${has ? "✓" : " "} ${s.name} (${s.by}, ${s.lic})\n      ${s.page}\n      unzip into assets-src/${s.into}`,
    );
    continue;
  }
  // Textures are written as <file>-color.jpg / -normal.jpg, so check the colour map.
  const check = s.how === "polyhaven" && s.kind === "texture" ? `${s.file}-color.jpg` : s.file;
  if (await exists(join(SRC, check))) {
    skipped.push(label);
    continue;
  }
  process.stdout.write(`  ${label} … `);
  try {
    const result = await fetchers[s.how](s);
    if (result === "token") {
      needToken.push(`${s.name} (${s.by}, ${s.lic})  https://sketchfab.com/3d-models/${s.id}`);
      console.log("needs SKETCHFAB_TOKEN");
    } else {
      done.push(...result);
      console.log("ok");
    }
  } catch (error) {
    failed.push(`${label}: ${error.message}`);
    console.log("failed");
  }
}

console.log(`\nDownloaded ${done.length}, already had ${skipped.length}, failed ${failed.length}.`);
for (const f of failed) console.log(`  ! ${f}`);
if (needToken.length) {
  console.log(`\nSketchfab (run \`pnpm assets:sketchfab\`, or download the GLB from each page):`);
  for (const n of needToken) console.log(`  - ${n}`);
}
if (manual.length) {
  console.log(`\nDownload in a browser (✓ = already unzipped):`);
  for (const m of manual) console.log(`  ${m}`);
}
