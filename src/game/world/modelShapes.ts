import {
  BufferAttribute,
  BufferGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  ShaderChunk,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { addWindSway } from "@/game/ambient/wind";
import type { LoadedModel } from "@/game/assets/useAsset";
import type { ShapePart } from "./instancing";

/** How a model's materials are adapted: plants sway and light from both sides, props don't. */
export type ModelKind = "foliage" | "solid";

/** Each file material gets one game copy per kind, shared by every slot that uses it. */
const adapted = new Map<string, MeshStandardMaterial>();

/**
 * Leaf cards and grass blades are double-sided, and three.js flips the normal on the back face,
 * so every blade seen from behind turns black. Foliage looks right lit the same from both sides.
 */
function litFromBothSides(material: MeshStandardMaterial) {
  const patchWind = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    patchWind(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      ShaderChunk.normal_fragment_begin.replace(
        "float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;",
        "float faceDirection = 1.0;",
      ),
    );
  };
  material.customProgramCacheKey = () => "foliage";
}

function gameMaterial(source: Material, kind: ModelKind): MeshStandardMaterial {
  const key = `${source.uuid}:${kind}`;
  let material = adapted.get(key);
  if (!material) {
    // Always a plain standard material: a physical one with transmission (glass, a woven
    // charpai) makes three.js render the whole scene a second time every frame.
    material = new MeshStandardMaterial({ color: "#6f8f3d" });
    if (source instanceof MeshStandardMaterial) {
      MeshStandardMaterial.prototype.copy.call(material, source);
    } else {
      // Unlit (MeshBasicMaterial) and other kinds: keep the colour, texture and cut-out.
      const basic = source as Partial<MeshStandardMaterial>;
      if (basic.color) material.color.copy(basic.color);
      material.map = basic.map ?? null;
      material.alphaMap = basic.alphaMap ?? null;
      material.alphaTest = basic.alphaTest ?? 0;
      material.transparent = basic.transparent ?? false;
      material.vertexColors = basic.vertexColors ?? false;
      material.side = source.side;
    }
    // Blending is swapped for a cut-out, so instances sort and shadow like everything else.
    if (material.transparent) {
      material.transparent = false;
      material.alphaTest = Math.max(material.alphaTest, 0.5);
    }
    // Matte and non-metallic, like the rest of the painted village.
    material.roughness = 0.92;
    material.metalness = 0;
    if (kind === "foliage") {
      addWindSway(material);
      litFromBothSides(material);
    }
    adapted.set(key, material);
  }
  return material;
}

/**
 * A copy with every attribute as plain floats. Optimised files store positions and normals as
 * normalised integers, which can't hold values once a transform is baked in.
 */
function floatCopy(source: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { count, itemSize } = attribute;
    const array = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < itemSize; k++) array[i * itemSize + k] = attribute.getComponent(i, k);
    }
    geometry.setAttribute(name, new BufferAttribute(array, itemSize));
  }
  if (source.index) geometry.setIndex(Array.from(source.index.array));
  return geometry;
}

function entryMatrix(model: LoadedModel): Matrix4 {
  const { scale = 1, rotationY = 0, offset = [0, 0, 0] } = model.entry;
  return new Matrix4().compose(
    new Vector3(...offset),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rotationY),
    new Vector3(scale, scale, scale),
  );
}

/** All of one variant's meshes, baked into its space and merged into one geometry per material. */
function variantParts(variant: Object3D, place: Matrix4, kind: ModelKind): ShapePart[] {
  const byMaterial = new Map<Material, BufferGeometry[]>();
  variant.updateWorldMatrix(true, true);
  // The variant's own rotation and scale are part of its shape (they size the plant); its
  // position isn't, so variants laid out side by side in a file all end up at the origin.
  const toShape = variant.matrix
    .clone()
    .setPosition(0, 0, 0)
    .multiply(variant.matrixWorld.clone().invert());

  variant.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = floatCopy(object.geometry as BufferGeometry);
    geometry.applyMatrix4(new Matrix4().multiplyMatrices(toShape, object.matrixWorld));
    geometry.applyMatrix4(place);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const material = gameMaterial(materials[0]!, kind);
    const list = byMaterial.get(material) ?? [];
    list.push(geometry);
    byMaterial.set(material, list);
  });

  return [...byMaterial].map(([material, geometries]) => {
    const geometry = geometries.length === 1 ? geometries[0]! : mergeGeometries(geometries);
    if (!geometry) throw new Error(`Couldn't merge the meshes of ${variant.name}`);
    geometry.computeBoundingSphere();
    return { geometry, material };
  });
}

/**
 * The variants of a model for instancing: one list of parts (e.g. bark and leaves) per
 * top-level node of the file, sized as the file has them with the manifest entry's transform
 * on top. A file with one top-level node is a single variant.
 */
export function modelVariants(model: LoadedModel, kind: ModelKind): ShapePart[][] {
  const place = entryMatrix(model);
  return model.gltf.scene.children.map((variant) => variantParts(variant, place, kind));
}

/** Picks a variant for a spot on the map, the same one every time. */
export function variantAt(x: number, z: number, count: number): number {
  const hash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return Math.floor((hash - Math.floor(hash)) * count) % count;
}
