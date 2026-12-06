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

/** Each file material gets one game copy with wind sway, shared by every slot that uses it. */
const swaying = new Map<string, MeshStandardMaterial>();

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

function swayingMaterial(source: Material): MeshStandardMaterial {
  const key = source.uuid;
  let material = swaying.get(key);
  if (!material) {
    material =
      source instanceof MeshStandardMaterial
        ? source.clone()
        : new MeshStandardMaterial({ color: "#6f8f3d" });
    // Matte and non-metallic, like the rest of the painted village.
    material.roughness = 0.92;
    material.metalness = 0;
    addWindSway(material);
    litFromBothSides(material);
    swaying.set(key, material);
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
function variantParts(variant: Object3D, place: Matrix4): ShapePart[] {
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
    const material = swayingMaterial(materials[0]!);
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
 * The variants of a vegetation model: one list of parts (e.g. bark and leaves) per top-level
 * node of the file, sized as the file has them with the manifest entry's transform on top.
 */
export function vegetationVariants(model: LoadedModel): ShapePart[][] {
  const place = entryMatrix(model);
  return model.gltf.scene.children.map((variant) => variantParts(variant, place));
}

/** Picks a variant for a spot on the map, the same one every time. */
export function variantAt(x: number, z: number, count: number): number {
  const hash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return Math.floor((hash - Math.floor(hash)) * count) % count;
}
