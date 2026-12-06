// Every model or texture the game can use from a file, by slot.
//
// A slot with no entry here falls back to the procedural version built in code, so the game
// always runs. To use a file: optimise it into public/assets (`pnpm assets`), then add one line
// here. Swapping a free model for your own later is the same one-line change.
//
// Put a version in each filename (`bike.v2.glb`): production caches /assets for a year, so a
// changed file needs a new name to be picked up.

/** Slots that can be filled with a glTF model. */
export type ModelSlot =
  // Phase 1: the player
  | "bike"
  | "rider"
  // Phase 2: vegetation
  | "tree.round"
  | "tree.tall"
  | "grass.tuft"
  | "flower"
  // Phase 3: props
  | "prop.charpai"
  | "prop.cart"
  | "prop.pot"
  | "prop.bench"
  | "prop.crate"
  | "prop.barrel";

/** Slots that can be filled with an image. */
export type TextureSlot =
  | "terrain.grass"
  | "terrain.earth"
  | "terrain.rock"
  | "road.asphalt"
  | "road.dirt"
  | "house.trim"
  | "env.sunset";

export interface ModelEntry {
  /** Path under public/, e.g. "/assets/models/bike.v1.glb". */
  url: string;
  /** Uniform scale applied on load, to bring the file to metres. */
  scale?: number;
  /** Turn (radians) about Y so the model faces +Z like the game's models. */
  rotationY?: number;
  /** Shift (m) applied after scale and rotation, e.g. to put the feet on the ground. */
  offset?: [number, number, number];
  /**
   * Maps the names the game looks for (e.g. "wheelFront") to node names in the file, for
   * models whose parts are named differently. Unmapped names are looked up as they are.
   */
  nodes?: Record<string, string>;
}

export interface TextureEntry {
  url: string;
  /** "srgb" for colour images, "linear" for data such as normal or roughness maps. */
  colorSpace: "srgb" | "linear";
  /** Times the image repeats across one UV unit. Tiling textures only. */
  repeat?: number;
}

export const MODELS: Partial<Record<ModelSlot, ModelEntry>> = {
  // "Low-Poly Vintage Bicycle" by wasabicats (CC-BY 4.0), cut into moving parts and fitted to
  // bike space by `pnpm assets:prepare`.
  bike: { url: "/assets/models/bike.v1.glb" },
  // Quaternius' Universal Base Characters body (CC0), dressed and given the Animation Library's
  // riding clip by `pnpm assets:prepare`.
  rider: { url: "/assets/models/rider.v3.glb" },
};

export const TEXTURES: Partial<Record<TextureSlot, TextureEntry>> = {};
