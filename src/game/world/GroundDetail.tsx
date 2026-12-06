"use client";

import { useTexture } from "@react-three/drei";
import { useEffect } from "react";
import { LinearSRGBColorSpace, type Texture } from "three";
import { TEXTURES } from "@/game/assets/manifest";
import { setGroundDetail } from "./groundShader";

/** How strongly the detail textures mark the ground: 1 doubles or halves the colour at most. */
const STRENGTH = 0.85;

const SLOTS = ["terrain.detail", "road.detail"] as const;
const LISTED = SLOTS.filter((slot) => TEXTURES[slot]);

function LoadedGroundDetail() {
  const loaded = useTexture(LISTED.map((slot) => TEXTURES[slot]!.url)) as Texture[];

  useEffect(() => {
    const bySlot = (slot: (typeof SLOTS)[number]) => {
      const texture = loaded[LISTED.indexOf(slot)];
      if (texture) {
        texture.colorSpace = LinearSRGBColorSpace;
        // The ground is mostly seen at a glancing angle from the saddle.
        texture.anisotropy = 8;
      }
      return texture ?? null;
    };
    setGroundDetail(bySlot("terrain.detail"), bySlot("road.detail"), STRENGTH);
    return () => setGroundDetail(null, null, 0);
  }, [loaded]);

  return null;
}

/**
 * Loads the ground and road detail textures from the manifest and hands them to the ground
 * materials (see groundShader.ts). Draws nothing itself; with no textures listed it does nothing.
 */
export const GroundDetail = LISTED.length > 0 ? LoadedGroundDetail : () => null;
