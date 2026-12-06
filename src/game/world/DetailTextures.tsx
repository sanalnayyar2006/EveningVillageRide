"use client";

import { useTexture } from "@react-three/drei";
import { useEffect } from "react";
import { LinearSRGBColorSpace, type Texture } from "three";
import { TEXTURES } from "@/game/assets/manifest";
import { setDetailTextures } from "./detailShader";

/** How strongly the detail textures mark surfaces: 1 doubles or halves the colour at most. */
const STRENGTH = { ground: 0.85, building: 1 };

const SLOTS = ["terrain.detail", "road.detail", "building.detail"] as const;
const LISTED = SLOTS.filter((slot) => TEXTURES[slot]);

function LoadedDetailTextures() {
  const loaded = useTexture(LISTED.map((slot) => TEXTURES[slot]!.url)) as Texture[];

  useEffect(() => {
    const bySlot = (slot: (typeof SLOTS)[number]) => {
      const texture = loaded[LISTED.indexOf(slot)];
      if (!texture) return null;
      texture.colorSpace = LinearSRGBColorSpace;
      // Ground and walls are mostly seen at a glancing angle from the saddle.
      texture.anisotropy = 8;
      return texture;
    };
    setDetailTextures(
      {
        terrain: bySlot("terrain.detail"),
        road: bySlot("road.detail"),
        building: bySlot("building.detail"),
      },
      STRENGTH,
    );
    return () =>
      setDetailTextures({ terrain: null, road: null, building: null }, { ground: 0, building: 0 });
  }, [loaded]);

  return null;
}

/**
 * Loads the ground, road and building detail textures from the manifest and hands them to the
 * patched materials (see detailShader.ts). Draws nothing itself; with no textures listed it
 * does nothing.
 */
export const DetailTextures = LISTED.length > 0 ? LoadedDetailTextures : () => null;
