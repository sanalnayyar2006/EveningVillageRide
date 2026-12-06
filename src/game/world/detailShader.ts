import {
  DataTexture,
  RepeatWrapping,
  RGBAFormat,
  type MeshStandardMaterial,
  type Texture,
} from "three";

/**
 * Surface detail for the ground, roads and buildings. A shader patch multiplies the painted
 * colour by a grey detail texture (the `terrain.detail`, `road.detail` and `building.detail`
 * slots in the manifest), so grass, furrowed soil, asphalt, plaster and roof tiles read up
 * close while the colours traced from the village map stay as they are.
 *
 * The textures are sampled in world space, at two scales so the tiling doesn't show, and the
 * detail fades out with distance where it would only shimmer.
 *
 * Until <DetailTextures/> hands over the loaded textures, and whenever the manifest has none,
 * strength is 0 and everything looks exactly as it did before.
 */

/** A 1×1 mid-grey texture: no detail. */
function neutralTexture(): DataTexture {
  const texture = new DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

export const detailUniforms = {
  uTerrainDetail: { value: neutralTexture() as Texture },
  uRoadDetail: { value: neutralTexture() as Texture },
  uBuildingDetail: { value: neutralTexture() as Texture },
  /** 0 = flat painted colour, 1 = full detail. */
  uDetailStrength: { value: 0 },
  uBuildingStrength: { value: 0 },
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
    Object.assign(shader.uniforms, detailUniforms);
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

/**
 * Building surfaces, by the `surface` attribute GeometryBatch writes: metres per repeat and
 * how strongly each shows. Index 0 (none) stays flat.
 */
const BUILDING_SURFACES = [
  // The whitewash photo has big blotches; faint and fine, it reads as hand-applied lime.
  { name: "plaster", tile: 1.4, strength: 0.32 },
  { name: "wood", tile: 1.1, strength: 0.9 },
  { name: "stone", tile: 1.6, strength: 0.9 },
  { name: "roof", tile: 1.8, strength: 0.9 },
] as const;

/**
 * Patch the material houses and landmarks are drawn with. Walls face every direction, so the
 * texture is projected from all three axes and blended by the surface normal (triplanar).
 */
export function addBuildingDetail(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, detailUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float surface;
varying float vSurface;
varying vec3 vBuildPos;
varying vec3 vBuildNormal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vSurface = surface;
vBuildPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vBuildNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    const pick = BUILDING_SURFACES.map(
      ({ tile, strength }, i) =>
        `${i === 0 ? "if" : "else if"} (vSurface < ${(i + 1.5).toFixed(1)}) { scale = ${(1 / tile).toFixed(4)}; channel = ${i}; amount = ${strength.toFixed(2)}; }`,
    ).join("\n    ");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform sampler2D uBuildingDetail;
uniform float uBuildingStrength;
varying float vSurface;
varying vec3 vBuildPos;
varying vec3 vBuildNormal;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
if (vSurface > 0.5) {
  float scale = 1.0;
  int channel = 0;
  float amount = 0.0;
  ${pick}
  vec3 blend = pow(abs(normalize(vBuildNormal)), vec3(4.0));
  blend /= blend.x + blend.y + blend.z;
  vec3 p = vBuildPos * scale;
  vec4 d = texture2D(uBuildingDetail, p.zy) * blend.x
         + texture2D(uBuildingDetail, p.xz) * blend.y
         + texture2D(uBuildingDetail, p.xy) * blend.z;
  float detail = channel == 0 ? d.r : channel == 1 ? d.g : channel == 2 ? d.b : d.a;
  float fade = 1.0 - smoothstep(60.0, 200.0, distance(vBuildPos, cameraPosition));
  diffuseColor.rgb *= mix(1.0, 2.0 * detail, uBuildingStrength * amount * fade);
}`,
      );
  };
  material.customProgramCacheKey = () => "building-detail";
  material.needsUpdate = true;
}

/** Hands loaded detail textures to every patched material; null leaves that surface flat. */
export function setDetailTextures(
  textures: { terrain: Texture | null; road: Texture | null; building: Texture | null },
  strength: { ground: number; building: number },
) {
  for (const texture of Object.values(textures)) {
    if (!texture) continue;
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.needsUpdate = true;
  }
  const u = detailUniforms;
  if (textures.terrain) u.uTerrainDetail.value = textures.terrain;
  if (textures.road) u.uRoadDetail.value = textures.road;
  if (textures.building) u.uBuildingDetail.value = textures.building;
  u.uDetailStrength.value = textures.terrain || textures.road ? strength.ground : 0;
  u.uBuildingStrength.value = textures.building ? strength.building : 0;
}
