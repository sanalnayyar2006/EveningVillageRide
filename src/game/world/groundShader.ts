import {
  DataTexture,
  RepeatWrapping,
  RGBAFormat,
  type MeshStandardMaterial,
  type Texture,
} from "three";

/**
 * Surface detail for the ground and roads. A shader patch multiplies the painted colour by a
 * grey detail texture (see the `terrain.detail` and `road.detail` slots in the manifest), so
 * grass, furrowed soil, pebbles and asphalt read up close while the colours traced from the
 * village map stay as they are.
 *
 * The textures are sampled in world space, at two scales so the tiling doesn't show, and the
 * detail fades out with distance where it would only shimmer.
 *
 * Until <GroundDetail/> hands over the loaded textures, and whenever the manifest has none,
 * strength is 0 and the ground looks exactly as it did before.
 */

/** A 1×1 mid-grey texture: no detail. */
function neutralTexture(): DataTexture {
  const texture = new DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

export const groundUniforms = {
  uTerrainDetail: { value: neutralTexture() as Texture },
  uRoadDetail: { value: neutralTexture() as Texture },
  /** 0 = flat painted colour, 1 = full detail. */
  uDetailStrength: { value: 0 },
};

/**
 * Per surface: metres covered by one repeat of its detail texture at the fine scale, and how
 * strongly it shows. The asphalt photo has big patched areas that read as mud, so it is kept
 * fine and faint.
 */
const SURFACES = {
  terrain: { tile: 3.2, strength: 0.8 },
  asphalt: { tile: 1.4, strength: 0.4 },
  dirt: { tile: 2.6, strength: 0.85 },
} as const;
/** The coarse scale repeats this many times less often, breaking up the fine one's grid. */
const COARSE = 3.7;
/** Detail fades between these distances (m) from the camera. */
const FADE = [40, 160] as const;
/** Ground steeper than this (normal's Y) turns to rock. */
const ROCK_FROM = [0.82, 0.62] as const;

/** Patch a ground material. The roads use one channel of road.detail, the terrain a mix. */
export function addGroundDetail(
  material: MeshStandardMaterial,
  surface: "terrain" | { road: "asphalt" | "dirt" },
): void {
  const terrain = surface === "terrain";
  const channel = terrain ? "" : surface.road === "asphalt" ? "r" : "g";
  const { tile, strength } = SURFACES[terrain ? "terrain" : surface.road];

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, groundUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vGroundPos;
${terrain ? "attribute vec4 groundMix;\nvarying vec4 vGroundMix;\nvarying float vGroundUp;" : ""}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
${terrain ? "vGroundMix = groundMix;\nvGroundUp = normalize(mat3(modelMatrix) * objectNormal).y;" : ""}`,
      );

    const fine = (1 / tile).toFixed(5);
    const coarse = (1 / (tile * COARSE)).toFixed(5);
    // Mixing the two scales lowers the contrast, so it's stretched back out afterwards.
    const sample = (tex: string) =>
      `(mix(texture2D(${tex}, p * ${fine}), texture2D(${tex}, p * ${coarse} + 0.37), 0.4) - 0.5) * 1.35 + 0.5`;

    const detail = terrain
      ? `vec4 a = ${sample("uTerrainDetail")};
  vec4 b = ${sample("uRoadDetail")};
  // groundMix: field soil, worn earth, stream pebbles, gravel; grass is whatever is left.
  float rock = smoothstep(${ROCK_FROM[0].toFixed(2)}, ${ROCK_FROM[1].toFixed(2)}, vGroundUp);
  vec4 w = vGroundMix * (1.0 - rock);
  float grass = max(0.0, 1.0 - w.x - w.y - w.z - w.w - rock);
  float detail = a.r * grass + a.g * w.x + a.b * w.y + a.a * w.z + b.a * w.w + b.b * rock;`
      : `float detail = (${sample("uRoadDetail")}).${channel};`;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform sampler2D uTerrainDetail;
uniform sampler2D uRoadDetail;
uniform float uDetailStrength;
varying vec3 vGroundPos;
${terrain ? "varying vec4 vGroundMix;\nvarying float vGroundUp;" : ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
{
  vec2 p = vGroundPos.xz;
  ${detail}
  float fade = 1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, distance(vGroundPos, cameraPosition));
  diffuseColor.rgb *= mix(1.0, 2.0 * detail, uDetailStrength * ${strength.toFixed(2)} * fade);
}`,
      );
  };
  material.customProgramCacheKey = () => `ground-detail-${terrain ? "terrain" : channel}`;
  material.needsUpdate = true;
}

/** Hands loaded detail textures to every patched material. */
export function setGroundDetail(terrain: Texture | null, road: Texture | null, strength: number) {
  for (const texture of [terrain, road]) {
    if (!texture) continue;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.needsUpdate = true;
  }
  if (terrain) groundUniforms.uTerrainDetail.value = terrain;
  if (road) groundUniforms.uRoadDetail.value = road;
  groundUniforms.uDetailStrength.value = terrain || road ? strength : 0;
}
