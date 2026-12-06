"use client";

import { useGLTF, useTexture } from "@react-three/drei";
import {
  LinearSRGBColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Object3D,
  type Texture,
} from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MODELS, TEXTURES, type ModelEntry, type ModelSlot, type TextureSlot } from "./manifest";

// Thin wrappers over drei's loaders. Both suspend while loading, so anything inside the
// <Suspense> in Game.tsx holds back the title screen until its files are in.
//
// Each hook throws for an empty slot: check hasModel / hasTexture first and render the
// procedural fallback instead (see ModelSlot.tsx). The manifest never changes at runtime, so
// that check always takes the same branch for a given slot.

/** Files are meshopt-compressed by `pnpm assets`. Draco stays off: it would fetch its decoder from a CDN. */
const USE_DRACO = false;
const USE_MESHOPT = true;

export const hasModel = (slot: ModelSlot) => MODELS[slot] !== undefined;
export const hasTexture = (slot: TextureSlot) => TEXTURES[slot] !== undefined;

export interface LoadedModel {
  gltf: GLTF;
  entry: ModelEntry;
  /** Finds a part by the name the game uses, following the entry's `nodes` map. */
  node: (name: string) => Object3D | undefined;
}

export function useModel(slot: ModelSlot): LoadedModel {
  const entry = MODELS[slot];
  if (!entry) throw new Error(`No model for slot "${slot}"; check hasModel() first`);
  const gltf = useGLTF(entry.url, USE_DRACO, USE_MESHOPT) as unknown as GLTF;
  return {
    gltf,
    entry,
    node: (name) => gltf.scene.getObjectByName(entry.nodes?.[name] ?? name),
  };
}

const loadedSets = new Map<
  string,
  { gltfs: GLTF[]; models: Partial<Record<ModelSlot, LoadedModel>> }
>();

/**
 * Loads every listed slot of `slots` at once; slots with no file are left out of the result,
 * so the caller draws its procedural version for those.
 */
export function useModels<S extends ModelSlot>(
  slots: readonly S[],
): Partial<Record<S, LoadedModel>> {
  const present = slots.filter(hasModel);
  const gltfs = useGLTF(
    present.map((slot) => MODELS[slot]!.url),
    USE_DRACO,
    USE_MESHOPT,
  ) as unknown as GLTF[];
  // The same object back while the files are the same, so callers can memoise on it.
  const key = present.join("|");
  const cached = loadedSets.get(key);
  if (cached && cached.gltfs.every((gltf, i) => gltf === gltfs[i])) {
    return cached.models as Partial<Record<S, LoadedModel>>;
  }
  const out: Partial<Record<S, LoadedModel>> = {};
  present.forEach((slot, i) => {
    const entry = MODELS[slot]!;
    const gltf = gltfs[i]!;
    out[slot] = {
      gltf,
      entry,
      node: (name) => gltf.scene.getObjectByName(entry.nodes?.[name] ?? name),
    };
  });
  loadedSets.set(key, { gltfs, models: out });
  return out;
}

/** Applies the entry's scale, turn and offset to an object holding the model. */
export function applyEntryTransform(target: Object3D, entry: ModelEntry) {
  target.scale.setScalar(entry.scale ?? 1);
  target.rotation.set(0, entry.rotationY ?? 0, 0);
  const [x, y, z] = entry.offset ?? [0, 0, 0];
  target.position.set(x, y, z);
}

export function useTextureSlot(slot: TextureSlot): Texture {
  const entry = TEXTURES[slot];
  if (!entry) throw new Error(`No texture for slot "${slot}"; check hasTexture() first`);
  const texture = useTexture(entry.url) as Texture;
  // drei caches the texture, so this setup runs on the same shared object each time.
  texture.colorSpace = entry.colorSpace === "srgb" ? SRGBColorSpace : LinearSRGBColorSpace;
  if (entry.repeat !== undefined) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.setScalar(entry.repeat);
  }
  texture.anisotropy = 4;
  return texture;
}

/** Starts downloading every listed file straight away, before the scene asks for it. */
function preloadAll() {
  if (typeof window === "undefined") return;
  for (const entry of Object.values(MODELS)) useGLTF.preload(entry.url, USE_DRACO, USE_MESHOPT);
  const images = Object.values(TEXTURES)
    .map((entry) => entry.url)
    .filter((url) => !url.endsWith(".hdr"));
  if (images.length) useTexture.preload(images);
}

preloadAll();
