"use client";

import { useEffect, useMemo } from "react";
import { Color, type BufferGeometry } from "three";
import { useModels } from "@/game/assets/useAsset";
import { GeometryBatch } from "./batch";
import { FLOWERS, GRASS_TUFTS, TREES, type TreeKind } from "./data/vegetation";
import { DetailCells, type DetailGroup } from "./DetailCells";
import {
  createDetailGroup,
  type DetailedShape,
  type InstanceSpec,
  type ShapePart,
} from "./instancing";
import { heightAt } from "./terrain";
import { variantAt, vegetationVariants } from "./vegetationModels";
import { PALETTE, WORLD_MATERIALS } from "./worldMaterials";

// Procedural tree, grass and flower shapes at scale 1, drawn when their slot in the asset
// manifest has no file. The trees' far versions, with a few big facets, are always used once
// a tree is far off.

function roundTree(b: GeometryBatch, far: boolean) {
  if (far) {
    b.cylinder(0.2, 0.28, 2.8, [0, 1.4, 0], PALETTE.bark, 4);
    b.blob(2.2, [0, 3.9, 0], PALETTE.leaf, [1.1, 0.85, 1.1], 0);
    b.blob(1.3, [0.9, 3.5, 0.2], PALETTE.darkLeaf, undefined, 0);
    return;
  }
  b.cylinder(0.18, 0.28, 2.8, [0, 1.4, 0], PALETTE.bark, 7);
  b.blob(1.9, [0, 3.8, 0], PALETTE.leaf, [1, 0.8, 1]);
  b.blob(1.3, [1.1, 3.4, 0.3], PALETTE.darkLeaf);
  b.blob(1.2, [-0.9, 3.5, -0.6], "#6a8a3a");
  b.blob(1.1, [0.2, 4.6, -0.4], "#6f8f3d");
}

function tallTree(b: GeometryBatch, far: boolean) {
  b.cylinder(0.12, 0.2, 4.8, [0, 2.4, 0], "#7a6650", far ? 4 : 6);
  b.blob(1.2, [0, 4.8, 0], PALETTE.darkLeaf, [1, 1.6, 1], far ? 0 : 1);
  if (!far) b.blob(0.9, [0.2, 6.4, 0.1], PALETTE.leaf, [1, 1.3, 1]);
}

const TREE_BUILDERS: Record<TreeKind, (b: GeometryBatch, far: boolean) => void> = {
  round: roundTree,
  tall: tallTree,
};

function buildShape(build: (b: GeometryBatch) => void): BufferGeometry {
  const batch = new GeometryBatch();
  build(batch);
  const geometry = batch.build();
  if (!geometry) throw new Error("Empty vegetation shape");
  return geometry;
}

/** Cell size (m) for splitting vegetation up so off-screen patches are skipped. */
const CELL_SIZE = 60;
/** Beyond this (m) trees switch to their far version. */
const TREE_DETAIL_DISTANCE = 80;
/** Beyond this (m) grass tufts and flowers are too small to see (and the haze hides them). */
const UNDERGROWTH_DISTANCE = 70;

function grassTuft(b: GeometryBatch) {
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    b.cone(0.05, 0.5, [Math.cos(angle) * 0.06, 0.25, Math.sin(angle) * 0.06], "#ffffff", 3, [
      Math.sin(angle) * 0.3,
      0,
      -Math.cos(angle) * 0.3,
    ]);
  }
}

function flower(b: GeometryBatch) {
  for (const [x, z, height] of [
    [0, 0, 0.32],
    [0.07, 0.04, 0.26],
    [-0.05, 0.06, 0.22],
  ] as const) {
    b.cylinder(0.01, 0.01, height, [x, height / 2, z], "#5c7a34", 3);
    b.blob(0.045, [x, height + 0.02, z], "#ffffff", undefined, 0);
  }
}

const FLOWER_COLOURS = ["#f08a24", "#f2c230", "#e8789a", "#f6f1e4"].map((c) => new Color(c));

/** Subtle per-instance colour variation so repeated shapes don't look stamped. */
function varied(random: number, hueShift = 0.04, lightness = 0.12): Color {
  return new Color(1, 1, 1).offsetHSL((random - 0.5) * hueShift, 0, (random - 0.5) * lightness);
}

const SLOTS = ["tree.round", "tree.tall", "grass.tuft", "flower"] as const;
const TREE_SLOTS: Record<TreeKind, (typeof SLOTS)[number]> = {
  round: "tree.round",
  tall: "tree.tall",
};

/** How a kind of plant is drawn: its near shape(s) and the stand-in for far away. */
interface PlantLook {
  /** One near shape per variant; the instances are shared out between them. */
  variants: ShapePart[][];
  far: ShapePart | null;
}

/** One detail group per variant, each holding the instances that landed on it. */
function plantGroups(
  name: string,
  look: PlantLook,
  specs: InstanceSpec[],
  draw: Pick<DetailedShape, "castShadow" | "farFrom" | "hideFrom">,
): DetailGroup[] {
  const count = look.variants.length;
  return look.variants.flatMap((near, v) => {
    const mine = count === 1 ? specs : specs.filter((s) => variantAt(s.x, s.z, count) === v);
    if (mine.length === 0) return [];
    return [
      createDetailGroup({ name: `${name}:${v}`, near, far: look.far, ...draw }, mine, CELL_SIZE),
    ];
  });
}

/** Every tree, grass tuft and flower in the village, drawn by distance (see DetailCells). */
export function Vegetation() {
  const models = useModels(SLOTS);

  const { groups, geometries } = useMemo(() => {
    const geometries: BufferGeometry[] = [];
    const keep = (geometry: BufferGeometry) => (geometries.push(geometry), geometry);
    const procedural = (geometry: BufferGeometry): ShapePart => ({
      geometry: keep(geometry),
      material: WORLD_MATERIALS.instanced,
    });
    /** The file's variants when the slot has one, otherwise the procedural shape. */
    const variantsFor = (slot: (typeof SLOTS)[number], fallback: () => BufferGeometry) => {
      const model = models[slot];
      if (!model) return [[procedural(fallback())]];
      const variants = vegetationVariants(model);
      for (const part of variants.flat()) keep(part.geometry);
      return variants;
    };

    const trees = (Object.keys(TREE_BUILDERS) as TreeKind[]).flatMap((kind) => {
      const specs: InstanceSpec[] = TREES.filter((t) => t.kind === kind).map((t) => ({
        x: t.x,
        y: heightAt(t.x, t.z),
        z: t.z,
        rotationY: t.rot,
        scale: t.scale,
        tint: varied(t.tint, 0.06, 0.18),
      }));
      const look: PlantLook = {
        variants: variantsFor(TREE_SLOTS[kind], () =>
          buildShape((b) => TREE_BUILDERS[kind](b, false)),
        ),
        // Far off, the low-poly procedural tree stands in whichever near shape is used.
        far: procedural(buildShape((b) => TREE_BUILDERS[kind](b, true))),
      };
      return plantGroups(`tree:${kind}`, look, specs, {
        castShadow: true,
        farFrom: TREE_DETAIL_DISTANCE,
        hideFrom: Infinity,
      });
    });

    const undergrowth = {
      castShadow: false,
      farFrom: UNDERGROWTH_DISTANCE,
      hideFrom: UNDERGROWTH_DISTANCE,
    };

    // Model grass is already green, so it is only nudged towards straw; the procedural tuft
    // is white and takes its whole colour from the tint.
    const grassModel = models["grass.tuft"] !== undefined;
    const grassColour = new Color(grassModel ? "#ffffff" : "#8e9a45");
    const dryColour = new Color(grassModel ? "#f2dc9a" : "#b9a85c");
    const grass = plantGroups(
      "grass",
      { variants: variantsFor("grass.tuft", () => buildShape(grassTuft)), far: null },
      GRASS_TUFTS.map((g, i) => ({
        x: g.x,
        y: heightAt(g.x, g.z),
        z: g.z,
        rotationY: g.rot,
        scale: g.scale,
        tint: grassColour.clone().lerp(dryColour, (i * 0.618) % 1),
      })),
      undergrowth,
    );

    // Model flowers carry their own colours; the procedural ones are white until tinted.
    const flowerModel = models.flower !== undefined;
    const flowers = plantGroups(
      "flowers",
      { variants: variantsFor("flower", () => buildShape(flower)), far: null },
      FLOWERS.map((f) => ({
        x: f.x,
        y: heightAt(f.x, f.z),
        z: f.z,
        rotationY: f.rot,
        scale: f.scale,
        tint: flowerModel
          ? varied((f.rot / 6.28) % 1)
          : (FLOWER_COLOURS[f.color] ?? FLOWER_COLOURS[0]!),
      })),
      undergrowth,
    );

    return { groups: [...trees, ...grass, ...flowers], geometries };
  }, [models]);

  useEffect(
    () => () => {
      for (const geometry of geometries) geometry.dispose();
    },
    [geometries],
  );

  return <DetailCells groups={groups} />;
}
