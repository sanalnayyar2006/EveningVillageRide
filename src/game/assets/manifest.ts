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
  // Phase 3: props and house parts, placed by the scenery builders (GeometryBatch.prop)
  | "prop.charpai"
  | "prop.cart"
  | "prop.crate"
  | "prop.handpump"
  | "house.window"
  | "house.door"
  | "house.shutters";

/**
 * Slots that can be filled with an image.
 *
 * The two detail textures are grey (mid-grey = no change) and hold one surface per channel;
 * the painted ground colour is multiplied by them, so they add texture, not colour.
 *   terrain.detail  R grass, G field soil, B worn earth, A stream pebbles
 *   road.detail     R asphalt, G dirt road, B rock, A gravel
 *   building.detail R plaster, G wood, B stone, A roof tiles (houses and landmarks)
 */
export type TextureSlot = "terrain.detail" | "road.detail" | "building.detail" | "env.sunset";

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
   * Vegetation slots (tree.*, grass.tuft, flower) treat each top-level node of the file as one
   * variant, drawn at its own position and scale, with its base at the origin and +Y up.
   *
   * Props face +Z with their pivot where the game places them: furniture and carts stand
   * centred on the origin; a house.window is centred on it with the wall face at z = 0; a
   * house.door is centred in x with its bottom on the origin and the wall face at z = 0.
   * Windows are tinted with the house's trim colour.
   *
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
  // Quaternius' Stylized Nature MegaKit (CC0), sized and grouped into variants by
  // `pnpm assets:prepare nature`.
  "tree.round": { url: "/assets/models/nature-tree-round.v1.glb" },
  "tree.tall": { url: "/assets/models/nature-tree-tall.v1.glb" },
  "grass.tuft": { url: "/assets/models/nature-grass.v1.glb" },
  flower: { url: "/assets/models/nature-flowers.v1.glb" },
  // Fitted to the procedural props' sizes by `pnpm assets:prepare props`.
  // "The Indian Charpai Khat" and "Handpump Indian style" by nayanpachori19 (CC-BY 4.0).
  "prop.charpai": { url: "/assets/models/prop-charpai.v1.glb" },
  "prop.handpump": { url: "/assets/models/prop-handpump.v1.glb" },
  // Quaternius' Medieval Village MegaKit (CC0).
  "prop.cart": { url: "/assets/models/prop-cart.v1.glb" },
  "prop.crate": { url: "/assets/models/prop-crate.v1.glb" },
  "house.window": { url: "/assets/models/prop-window.v1.glb" },
  "house.door": { url: "/assets/models/prop-door.v1.glb" },
  "house.shutters": { url: "/assets/models/prop-shutters.v1.glb" },
};

export const TEXTURES: Partial<Record<TextureSlot, TextureEntry>> = {
  // Grey detail from Poly Haven ground textures (CC0), built by `pnpm assets:prepare nature`.
  "terrain.detail": { url: "/assets/textures/terrain-detail.v1.webp", colorSpace: "linear" },
  "road.detail": { url: "/assets/textures/road-detail.v1.webp", colorSpace: "linear" },
  // From Poly Haven wall and roof textures (CC0), built by `pnpm assets:prepare props`.
  "building.detail": { url: "/assets/textures/building-detail.v1.webp", colorSpace: "linear" },
};
