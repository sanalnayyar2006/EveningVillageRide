#!/usr/bin/env node
// Builds game-ready source files out of downloaded packs, before `pnpm assets` optimises them.
//
// Usage: pnpm assets:prepare [rider|bike|nature|props]   (no argument builds everything)
//
// rider.v3.glb: the Universal Base Characters male body, dressed in a kurta and pajama cut from
//   its own skin, with the Animation Library's riding clip retargeted onto its skeleton.
// bike.v1.glb: the Vintage roadster cut into the game's moving parts and fitted to bike space.
// nature-*.v1.glb and *-detail.v1.png: vegetation and ground detail (see nature.mjs).
// prop-*.v1.glb, building-detail*.v1.png: props, house parts and wall detail
//   (see props.mjs).

import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { Quaternion } from "three";
import { prepareNature } from "./nature.mjs";
import { prepareProps } from "./props.mjs";

const ROOT = resolve(import.meta.dirname, "../..");
const SRC = join(ROOT, "assets-src");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const exists = (p) =>
  access(p).then(
    () => true,
    () => false,
  );

/** Clips the rider plays; IK moves the legs and arms on top of them. */
const RIDER_CLIPS = ["Driving_Loop"];

async function findFile(dir, pattern, extension) {
  if (!(await exists(dir))) return null;
  const files = await readdir(dir, { recursive: true });
  const hit = files.find((f) => f.toLowerCase().endsWith(extension) && pattern.test(f));
  return hit ? join(dir, hit) : null;
}

/** Reads a .gltf whose image names don't all match the files shipped next to it. */
async function readGltfLenient(path) {
  const json = JSON.parse(await readFile(path, "utf8"));
  const dir = dirname(path);
  const resources = {};
  for (const buffer of json.buffers ?? []) {
    resources[buffer.uri] = new Uint8Array(await readFile(join(dir, buffer.uri)));
  }
  for (const image of json.images ?? []) {
    // The base characters point at "X_png.png" but ship "X.png".
    const candidates = [image.uri, image.uri.replace(/_png\.png$/, ".png")];
    for (const name of candidates) {
      if (await exists(join(dir, name))) {
        resources[image.uri] = new Uint8Array(await readFile(join(dir, name)));
        break;
      }
    }
  }
  return io.readJSON({ json, resources });
}

/** Animation Library (Rigify) bone → Base Characters (Unreal-style) bone. */
function baseBoneFor(name) {
  const side = (s) => s.toLowerCase();
  const rules = [
    [/^DEF-hips$/, () => "pelvis"],
    [/^DEF-spine\.00(\d)$/, (m) => `spine_0${m[1]}`],
    [/^DEF-neck$/, () => "neck_01"],
    [/^DEF-head$/, () => "Head"],
    [/^DEF-shoulder\.([LR])$/, (m) => `clavicle_${side(m[1])}`],
    [/^DEF-upper_arm\.([LR])$/, (m) => `upperarm_${side(m[1])}`],
    [/^DEF-forearm\.([LR])$/, (m) => `lowerarm_${side(m[1])}`],
    [/^DEF-hand\.([LR])$/, (m) => `hand_${side(m[1])}`],
    [/^DEF-f_(index|middle|pinky|ring)\.0(\d)\.([LR])$/, (m) => `${m[1]}_0${m[2]}_${side(m[3])}`],
    [/^DEF-thumb\.0(\d)\.([LR])$/, (m) => `thumb_0${m[1]}_${side(m[2])}`],
    [/^DEF-thigh\.([LR])$/, (m) => `thigh_${side(m[1])}`],
    [/^DEF-shin\.([LR])$/, (m) => `calf_${side(m[1])}`],
    [/^DEF-foot\.([LR])$/, (m) => `foot_${side(m[1])}`],
    [/^DEF-toe\.([LR])$/, (m) => `ball_${side(m[1])}`],
  ];
  for (const [pattern, to] of rules) {
    const m = name.match(pattern);
    if (m) return to(m);
  }
  return null;
}

const depth = (node) => {
  let d = 0;
  for (let p = node.getParentNode(); p; p = p.getParentNode()) d++;
  return d;
};

/** A node's local rotation at time t from an animation's rotation channels, or its rest rotation. */
function rotationAt(node, channels, t, out) {
  const sampler = channels.get(node);
  if (!sampler) return out.fromArray(node.getRotation());
  const times = sampler.getInput().getArray();
  const values = sampler.getOutput().getArray();
  // Cubic-spline keys store [in-tangent, value, out-tangent]; use the value.
  const stride = sampler.getInterpolation() === "CUBICSPLINE" ? 12 : 4;
  const offset = stride === 12 ? 4 : 0;
  const key = (i) => new Quaternion().fromArray(values, i * stride + offset);
  if (t <= times[0]) return out.copy(key(0));
  const last = times.length - 1;
  if (t >= times[last]) return out.copy(key(last));
  let i = 0;
  while (times[i + 1] < t) i++;
  if (sampler.getInterpolation() === "STEP") return out.copy(key(i));
  const f = (t - times[i]) / (times[i + 1] - times[i]);
  return out.slerpQuaternions(key(i), key(i + 1), f);
}

/** World rotations of every node at time t (rest pose when `channels` is empty). */
function worldRotations(root, channels, t) {
  const world = new Map();
  const nodes = root
    .listNodes()
    .slice()
    .sort((a, b) => depth(a) - depth(b));
  for (const node of nodes) {
    const local = rotationAt(node, channels, t, new Quaternion());
    const parent = node.getParentNode();
    world.set(node, parent ? world.get(parent).clone().multiply(local) : local);
  }
  return world;
}

/**
 * Copies a clip from the Animation Library skeleton onto the base character skeleton. Each bone
 * turns away from its rest pose by the same world-space rotation as its source bone, so the two
 * skeletons' different bone axes don't matter. Only rotations are copied: the game places the
 * hips itself.
 */
function retargetClip(source, clipName, target) {
  const clip = source
    .getRoot()
    .listAnimations()
    .find((a) => a.getName() === clipName);
  if (!clip) throw new Error(`No clip ${clipName} in the Animation Library`);
  const channels = new Map();
  for (const channel of clip.listChannels()) {
    if (channel.getTargetPath() === "rotation")
      channels.set(channel.getTargetNode(), channel.getSampler());
  }
  const times = [
    ...new Set([...channels.values()].flatMap((s) => [...s.getInput().getArray()])),
  ].sort((a, b) => a - b);

  const targetByName = new Map(
    target
      .getRoot()
      .listNodes()
      .map((n) => [n.getName(), n]),
  );
  const pairs = source
    .getRoot()
    .listNodes()
    .map((node) => [node, targetByName.get(baseBoneFor(node.getName()))])
    .filter(([, to]) => to);
  const sourceRest = worldRotations(source.getRoot(), new Map(), 0);
  const targetNodes = target
    .getRoot()
    .listNodes()
    .slice()
    .sort((a, b) => depth(a) - depth(b));
  const targetRest = worldRotations(target.getRoot(), new Map(), 0);
  const sourceOf = new Map(pairs.map(([from, to]) => [to, from]));

  /** target node → flat quaternion keys */
  const keys = new Map(pairs.map(([, to]) => [to, []]));
  for (const t of times) {
    const sourceWorld = worldRotations(source.getRoot(), channels, t);
    const targetWorld = new Map();
    for (const node of targetNodes) {
      const parent = node.getParentNode();
      const parentWorld = parent ? targetWorld.get(parent) : new Quaternion();
      const from = sourceOf.get(node);
      if (!from) {
        targetWorld.set(
          node,
          parentWorld.clone().multiply(new Quaternion().fromArray(node.getRotation())),
        );
        continue;
      }
      const turn = sourceWorld.get(from).clone().multiply(sourceRest.get(from).clone().invert());
      const world = turn.multiply(targetRest.get(node));
      targetWorld.set(node, world);
      const local = parentWorld.clone().invert().multiply(world).normalize();
      keys.get(node).push(local.x, local.y, local.z, local.w);
    }
  }

  const buffer = target.getRoot().listBuffers()[0];
  const input = target
    .createAccessor()
    .setType("SCALAR")
    .setArray(new Float32Array(times))
    .setBuffer(buffer);
  const animation = target.createAnimation(clipName);
  for (const [node, values] of keys) {
    const sampler = target
      .createAnimationSampler()
      .setInput(input)
      .setOutput(
        target
          .createAccessor()
          .setType("VEC4")
          .setArray(new Float32Array(values))
          .setBuffer(buffer),
      )
      .setInterpolation("LINEAR");
    animation.addSampler(sampler);
    animation.addChannel(
      target
        .createAnimationChannel()
        .setTargetNode(node)
        .setTargetPath("rotation")
        .setSampler(sampler),
    );
  }
  return pairs.length;
}

/**
 * The base body is bare, so the clothes are cut out of its own skin: each triangle goes to a
 * material by the bone that moves it most. The game tints "kurta" and "pajama" with the
 * outfit's colours; head, neck and hands keep the textured skin.
 */
function dressBody(document) {
  const root = document.getRoot();
  const plain = (name, color) =>
    document
      .createMaterial(name)
      .setBaseColorFactor([...color, 1])
      .setRoughnessFactor(0.88)
      .setMetallicFactor(0);
  // Distinct colours, or the optimiser merges the materials (the game re-tints them anyway).
  const clothes = {
    kurta: plain("kurta", [1, 1, 1]),
    pajama: plain("pajama", [0.95, 0.93, 0.88]),
    sandal: plain("sandal", [0.12, 0.075, 0.05]),
  };
  const regionOf = (bone, y) => {
    if (/^(Head|hand_|index_|middle_|pinky_|ring_|thumb_)/.test(bone)) return null;
    if (bone === "neck_01") return y < 1.47 ? "kurta" : null;
    if (/^(foot_|ball_)/.test(bone)) return "sandal";
    // Cut at the hip joint: a height cut across the thighs leaves a jagged, triangle-sized hem.
    if (/^(thigh_|calf_)/.test(bone)) return "pajama";
    return "kurta"; // pelvis, spine, clavicles, arms
  };

  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const jointNames = skin.listJoints().map((j) => j.getName());
    for (const primitive of mesh.listPrimitives()) {
      const joints = primitive.getAttribute("JOINTS_0");
      const weights = primitive.getAttribute("WEIGHTS_0");
      const positions = primitive.getAttribute("POSITION");
      const indices = primitive.getIndices();
      if (!joints || !weights || !indices) continue;
      // Only the body: the eyes and hair have one bone each and no clothes.
      if (!/superhero/i.test(primitive.getMaterial()?.getName() ?? "")) continue;

      const groups = { skin: [], kurta: [], pajama: [], sandal: [] };
      const j = [];
      const w = [];
      const p = [];
      for (let t = 0; t < indices.getCount(); t += 3) {
        const score = new Map();
        let y = 0;
        for (let k = 0; k < 3; k++) {
          const v = indices.getScalar(t + k);
          joints.getElement(v, j);
          weights.getElement(v, w);
          for (let i = 0; i < 4; i++) score.set(j[i], (score.get(j[i]) ?? 0) + w[i]);
          y += positions.getElement(v, p)[1] / 3;
        }
        const [bone] = [...score].reduce((best, s) => (s[1] > best[1] ? s : best));
        groups[regionOf(jointNames[bone], y) ?? "skin"].push(t);
      }

      for (const [region, tris] of Object.entries(groups)) {
        if (region === "skin" || !tris.length) continue;
        const part = primitive.clone().setMaterial(clothes[region]);
        const list = [];
        for (const t of tris) for (let k = 0; k < 3; k++) list.push(indices.getScalar(t + k));
        part.setIndices(
          document
            .createAccessor()
            .setType("SCALAR")
            .setArray(new Uint32Array(list))
            .setBuffer(indices.getBuffer()),
        );
        mesh.addPrimitive(part);
      }
      const skinList = [];
      for (const t of groups.skin)
        for (let k = 0; k < 3; k++) skinList.push(indices.getScalar(t + k));
      primitive.setIndices(
        document
          .createAccessor()
          .setType("SCALAR")
          .setArray(new Uint32Array(skinList))
          .setBuffer(indices.getBuffer()),
      );
      console.log(
        "    body split:",
        Object.entries(groups)
          .map(([k, v]) => `${k} ${v.length}`)
          .join(", "),
      );
    }
  }
}

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * A loose copy of part of the body: the same triangles and skin weights, pushed out along the
 * normals by `offset(position, bone)` metres, so cloth stands off the skin instead of being
 * painted on it.
 */
function shell(document, primitive, jointNames, offset) {
  const buffer = document.getRoot().listBuffers()[0];
  const indices = primitive.getIndices().getArray();
  const remap = new Map();
  for (const i of indices) if (!remap.has(i)) remap.set(i, remap.size);
  const used = [...remap.keys()];
  const read = (semantic) => {
    const accessor = primitive.getAttribute(semantic);
    return used.map((i) => accessor.getElement(i, []));
  };
  const positions = read("POSITION");
  const normals = read("NORMAL");
  const joints = read("JOINTS_0");
  const weights = read("WEIGHTS_0");
  const moved = positions.map((p, v) => {
    const strongest = weights[v].indexOf(Math.max(...weights[v]));
    const d = offset(p, jointNames[joints[v][strongest]]);
    return p.map((c, k) => c + normals[v][k] * d);
  });
  const accessor = (type, Array, values) =>
    document.createAccessor().setType(type).setArray(new Array(values.flat())).setBuffer(buffer);
  return document
    .createPrimitive()
    .setMaterial(primitive.getMaterial())
    .setAttribute("POSITION", accessor("VEC3", Float32Array, moved))
    .setAttribute("NORMAL", accessor("VEC3", Float32Array, normals))
    .setAttribute("JOINTS_0", accessor("VEC4", Uint16Array, joints))
    .setAttribute("WEIGHTS_0", accessor("VEC4", Float32Array, weights))
    .setIndices(
      accessor(
        "SCALAR",
        Uint32Array,
        [...indices].map((i) => remap.get(i)),
      ),
    );
}

/** The kurta's tunic skirt, waist to knee in bind pose (m). Centre is a little behind the hips. */
const SKIRT = {
  top: 1.09,
  hem: 0.56,
  centerZ: -0.025,
  // Cut roomy: the thighs come within 2 cm of a closer skirt, and spread on the pedals.
  radiusTop: [0.2, 0.17],
  radiusHem: [0.28, 0.23],
  /** The side slits open below this share of the length: short, as higher up they gape wide
   *  whenever a knee comes up on the pedal. */
  slitFrom: 0.7,
  /** Half-width of each slit (radians around the body). */
  slitHalfAngle: 0.14,
  rows: 12,
  columns: 36,
};

/**
 * A knee-length tunic skirt, front and back panels split at the sides like a kurta. The panels
 * hang from the pelvis and hand over to the thighs further down, so on the bike the front panel
 * lies across the lap instead of sticking out through the legs.
 */
function kurtaSkirt(document, material, jointIndex) {
  const buffer = document.getRoot().listBuffers()[0];
  const { rows, columns } = SKIRT;
  const positions = [];
  const normals = [];
  const joints = [];
  const weights = [];
  const pelvis = jointIndex.get("pelvis");
  const thighL = jointIndex.get("thigh_l");
  const thighR = jointIndex.get("thigh_r");
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const y = SKIRT.top + (SKIRT.hem - SKIRT.top) * v;
    // Flares a little faster near the top, over the hips.
    const flare = Math.sqrt(v);
    const rx = SKIRT.radiusTop[0] + (SKIRT.radiusHem[0] - SKIRT.radiusTop[0]) * flare;
    const rz = SKIRT.radiusTop[1] + (SKIRT.radiusHem[1] - SKIRT.radiusTop[1]) * flare;
    for (let c = 0; c <= columns; c++) {
      const angle = (c / columns) * Math.PI * 2; // 0 = front, +X = rider's left
      const x = rx * Math.sin(angle);
      const z = SKIRT.centerZ + rz * Math.cos(angle);
      positions.push(x, y, z);
      const n = [Math.sin(angle) / rx, 0.15, Math.cos(angle) / rz];
      const length = Math.hypot(...n);
      normals.push(...n.map((k) => k / length));
      // The front and sides go over to the thighs just below the waist: a half-way blend sits
      // inside a thigh once it swings forward, and the leg shows through. The back stays with
      // the pelvis longer, so a raised knee doesn't pull it off the seat.
      const front = (1 + Math.cos(angle)) / 2;
      const share = 0.6 + 0.4 * Math.max(Math.cos(angle), 0);
      const side = Math.sin(angle) ** 2;
      const ramp = smoothstep(0, 0.25, v) * front + smoothstep(0.1, 0.55, v) * (1 - front);
      const toThighs = ramp * (share + (1 - share) * side);
      const left = Math.min(Math.max(0.5 + x / 0.16, 0), 1);
      joints.push(pelvis, thighL, thighR, 0);
      weights.push(1 - toThighs, toThighs * left, toThighs * (1 - left), 0);
    }
  }
  const indices = [];
  const stride = columns + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const angle = ((c + 0.5) / columns) * Math.PI * 2;
      const atSide = Math.abs(Math.cos(angle)) < Math.sin(SKIRT.slitHalfAngle);
      if (atSide && r / rows >= SKIRT.slitFrom) continue;
      const a = r * stride + c;
      const b = a + 1;
      const d = a + stride;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const accessor = (type, Array, values) =>
    document.createAccessor().setType(type).setArray(new Array(values)).setBuffer(buffer);
  return document
    .createPrimitive()
    .setMaterial(material)
    .setAttribute("POSITION", accessor("VEC3", Float32Array, positions))
    .setAttribute("NORMAL", accessor("VEC3", Float32Array, normals))
    .setAttribute("JOINTS_0", accessor("VEC4", Uint16Array, joints))
    .setAttribute("WEIGHTS_0", accessor("VEC4", Float32Array, weights))
    .setIndices(accessor("SCALAR", Uint32Array, indices));
}

/**
 * Loosens the clothes cut by dressBody: a kurta that stands off the torso with roomy sleeves and
 * a knee-length skirt, and a pajama that is loose at the hip and narrows to the ankle.
 */
function tailorClothes(document) {
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const jointNames = skin.listJoints().map((j) => j.getName());
    const jointIndex = new Map(jointNames.map((name, i) => [name, i]));
    for (const primitive of mesh.listPrimitives()) {
      const material = primitive.getMaterial();
      const name = material?.getName();
      if (name === "kurta") {
        material.setDoubleSided(true);
        mesh.addPrimitive(
          shell(document, primitive, jointNames, (p, bone) => {
            if (bone === "neck_01") return 0.006; // a close collar
            if (/^(upperarm|lowerarm)_/.test(bone)) return 0.024; // roomy sleeves
            return 0.02;
          }),
        );
        mesh.addPrimitive(kurtaSkirt(document, material, jointIndex));
      } else if (name === "pajama") {
        // Loose at the hip, gathered at the ankle (churidar).
        mesh.addPrimitive(
          shell(
            document,
            primitive,
            jointNames,
            (p) => 0.005 + 0.017 * smoothstep(0.1, 0.85, p[1]),
          ),
        );
      }
    }
  }
}

/** The hairstyle the rider wears, from the pack's Hairstyles/Rigged to Head Bone folder. */
const HAIRSTYLE = "Hair_SimpleParted";

/**
 * Adds a hairstyle to the body. The pack's hairstyles are skinned to the same skeleton, so the
 * mesh is copied over and bound to the body's skin, joint by joint name.
 */
async function addHair(document, path) {
  const hair = await readGltfLenient(path);
  const body = document
    .getRoot()
    .listNodes()
    .find((n) => n.getSkin() && n.getMesh());
  const skin = body.getSkin();
  const jointIndex = new Map(skin.listJoints().map((j, i) => [j.getName(), i]));
  const buffer = document.getRoot().listBuffers()[0];
  const materials = new Map(
    document
      .getRoot()
      .listMaterials()
      .map((m) => [m.getName(), m]),
  );
  const mesh = document.createMesh(HAIRSTYLE);

  for (const node of hair.getRoot().listNodes()) {
    if (!node.getMesh() || !node.getSkin()) continue;
    const names = node
      .getSkin()
      .listJoints()
      .map((j) => j.getName());
    for (const primitive of node.getMesh().listPrimitives()) {
      const copy = document.createPrimitive();
      for (const semantic of primitive.listSemantics()) {
        const accessor = primitive.getAttribute(semantic);
        let array = accessor.getArray().slice();
        if (semantic.startsWith("JOINTS_")) array = array.map((j) => jointIndex.get(names[j]) ?? 0);
        copy.setAttribute(
          semantic,
          document
            .createAccessor()
            .setType(accessor.getType())
            .setArray(array)
            .setNormalized(accessor.getNormalized())
            .setBuffer(buffer),
        );
      }
      copy.setIndices(
        document
          .createAccessor()
          .setType("SCALAR")
          .setArray(primitive.getIndices().getArray().slice())
          .setBuffer(buffer),
      );
      // Same texture as the eyebrows' material when it's there.
      const name = primitive.getMaterial()?.getName();
      copy.setMaterial(materials.get(name) ?? body.getMesh().listPrimitives()[0].getMaterial());
      mesh.addPrimitive(copy);
    }
  }
  // The pack's hair texture is grey, made to be tinted: dye it (and the eyebrows) black-brown.
  for (const material of document.getRoot().listMaterials()) {
    if (/hair/i.test(material.getName())) material.setBaseColorFactor([0.16, 0.12, 0.1, 1]);
  }
  const node = document.createNode(HAIRSTYLE).setMesh(mesh).setSkin(skin);
  (body.getParentNode() ?? document.getRoot().listScenes()[0]).addChild(node);
}

async function prepareRider() {
  const library = await findFile(join(SRC, "packs/universal-animation-library"), /godot/i, ".glb");
  const body = await findFile(
    join(SRC, "packs/universal-base-characters"),
    /Godot - UE\/Superhero_Male_FullBody/,
    ".gltf",
  );
  if (!library || !body) {
    console.log("  - rider: unzip the Universal Animation Library and Base Characters packs first");
    return;
  }
  const source = await io.read(library);
  const document = await readGltfLenient(body);
  const bones = retargetClip(source, RIDER_CLIPS[0], document);
  dressBody(document);
  tailorClothes(document);
  const hair = await findFile(
    join(SRC, "packs/universal-base-characters"),
    new RegExp(`Rigged to Head Bone/.*${HAIRSTYLE}`),
    ".gltf",
  );
  if (hair) await addHair(document, hair);

  await document.transform(prune({ keepLeaves: true }));
  const out = join(SRC, "models/rider.v3.glb");
  await io.write(out, document);
  const head = document
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === "Head");
  console.log(
    `  + models/rider.v3.glb (clip ${RIDER_CLIPS[0]} on ${bones} bones; head bone at y ${head.getWorldTranslation()[1].toFixed(3)})`,
  );
}

// ---------------------------------------------------------------------------------------------
// bike.v1.glb: the Sketchfab "Low-Poly Vintage Bicycle" re-cut into the parts the game moves.
//
// The download is one mesh per material, with the fork welded into the frame, the mudguards
// inside the wheels, the chain inside the chainring and the pedals inside the crank arms. This
// splits those apart and bakes everything into bike space (metres, +Z forward, origin on the
// ground under the pedals), scaled so the tyres match the game's wheel radius. Each moving part
// becomes a named node whose pivot sits on its real axis:
//
//   bike
//   ├─ frame                     frame, saddle, carrier, chain, rear mudguard
//   ├─ wheelRear                 at the rear axle, spins about X
//   ├─ crank                     at the bottom bracket, spins about X (right arm down at 0)
//   │  ├─ pedalL, pedalR         at the pedal axles, counter-rotated to stay level
//   └─ steer                     at the bottom of the head tube, tilted back by the head angle;
//      │                         fork, stem, bars, lamp, front mudguard; turns about its Y
//      └─ wheelFront             at the front axle (in the tilted space), spins about X
//
// Your own bike only needs the same node names and pivots (see src/game/bike/bikeGeometry.ts).

const WHEEL_RADIUS = 0.34; // BIKE_CONFIG.wheelRadius
/** Bike-space Z of the bottom bracket, matching BIKE_POINTS. */
const BOTTOM_BRACKET_Z = -0.02;

/** Raw file triangles grouped by connected pieces (vertices welded by position). */
function components(positions, indices) {
  const key = new Map();
  const id = positions.map((p, i) => {
    const k = p.map((v) => Math.round(v * 1e4)).join(",");
    if (!key.has(k)) key.set(k, i);
    return key.get(k);
  });
  const parent = id.slice();
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = find(id[indices[t]]);
    parent[find(id[indices[t + 1]])] = a;
    parent[find(id[indices[t + 2]])] = a;
  }
  const groups = new Map();
  for (let t = 0; t < indices.length; t += 3) {
    const root = find(id[indices[t]]);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }
  return [...groups.values()];
}

function bounds(points) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]);
      hi[k] = Math.max(hi[k], p[k]);
    }
  }
  return { lo, hi, center: lo.map((v, k) => (v + hi[k]) / 2) };
}

const rotateX = (p, angle) => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
};
const sub = (a, b) => a.map((v, k) => v - b[k]);
const round = (p) => p.map((v) => +v.toFixed(3));

/**
 * The file's saddle sits right on the frame, too low for an adult's legs. Slide it up the seat
 * tube (file space) and add a seat post under it.
 */
const SADDLE_RAISE = 0.075;
function raiseSaddle(seat, pieces, metal) {
  // Seat tube direction, from the bottom bracket to the seat cluster (y, z in file space).
  const length = Math.hypot(0.4175, 0.18);
  const up = [0, 0.4175 / length, 0.18 / length];
  seat.attributes.POSITION = seat.attributes.POSITION.map((p) =>
    p.map((v, k) => v + up[k] * SADDLE_RAISE),
  );

  // A plain 8-sided post from inside the seat cluster to inside the raised saddle.
  const base = [0, 0.66, 0.272];
  const top = base.map((v, k) => v + up[k] * (SADDLE_RAISE + 0.035));
  const radius = 0.009;
  const sides = 8;
  const side = [1, 0, 0];
  const across = [0, -up[2], up[1]];
  const POSITION = [];
  const NORMAL = [];
  const indices = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const n = side.map((v, k) => v * Math.cos(a) + across[k] * Math.sin(a));
    for (const end of [base, top]) {
      POSITION.push(end.map((v, k) => v + n[k] * radius));
      NORMAL.push(n);
    }
    const j = (i + 1) % sides;
    indices.push(i * 2, j * 2, i * 2 + 1, i * 2 + 1, j * 2, j * 2 + 1);
  }
  pieces.push({ part: "SeatPost", material: metal, attributes: { POSITION, NORMAL }, indices });
}

async function prepareBike() {
  const source = join(SRC, "models/roadster.v1.glb");
  if (!(await exists(source))) {
    console.log("  - bike: download the roadster first (pnpm assets:sketchfab)");
    return;
  }
  const document = await io.read(source);
  const root = document.getRoot();
  const buffer = root.listBuffers()[0];

  // 1. Every primitive as plain arrays in the file's world space, tagged with its part name.
  const pieces = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const part = node.getParentNode()?.getName() ?? node.getName();
    const m = node.getWorldMatrix();
    const point = (p) =>
      [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]);
    const direction = (n) => {
      const d = [0, 1, 2].map((k) => m[k] * n[0] + m[4 + k] * n[1] + m[8 + k] * n[2]);
      const length = Math.hypot(...d) || 1;
      return d.map((v) => v / length);
    };
    for (const primitive of mesh.listPrimitives()) {
      const attributes = {};
      for (const semantic of primitive.listSemantics()) {
        const accessor = primitive.getAttribute(semantic);
        const values = [];
        for (let i = 0; i < accessor.getCount(); i++) values.push(accessor.getElement(i, []));
        attributes[semantic] = values;
      }
      attributes.POSITION = attributes.POSITION.map(point);
      if (attributes.NORMAL) attributes.NORMAL = attributes.NORMAL.map(direction);
      delete attributes.TANGENT;
      const indexAccessor = primitive.getIndices();
      const indices = indexAccessor
        ? Array.from(indexAccessor.getArray())
        : attributes.POSITION.map((_, i) => i);
      pieces.push({ part, material: primitive.getMaterial(), attributes, indices });
    }
  }
  const piece = (part) => pieces.filter((p) => p.part === part);
  raiseSaddle(piece("Seat")[0], pieces, piece("Pedal")[0].material);

  // 2. Measure the bike in the file's space: tyres give the axles and the ground.
  const tyres = (part) =>
    components(piece(part)[0].attributes.POSITION, piece(part)[0].indices).map((tris) => {
      const { POSITION } = piece(part)[0].attributes;
      const pts = tris.flatMap((t) =>
        [0, 1, 2].map((j) => POSITION[piece(part)[0].indices[t + j]]),
      );
      return { tris, ...bounds(pts) };
    });
  const wheelOf = (part) => {
    const comps = tyres(part);
    const tyre = comps.reduce((a, b) => (b.hi[1] - b.lo[1] > a.hi[1] - a.lo[1] ? b : a));
    return { comps, axle: tyre.center, radius: (tyre.hi[1] - tyre.lo[1]) / 2, ground: tyre.lo[1] };
  };
  const front = wheelOf("FrontWheel");
  const rear = wheelOf("BackWheel");
  const pedalPiece = piece("Pedal")[0];
  const pedalBlocks = [1, -1].map((side) => {
    const pts = pedalPiece.attributes.POSITION.filter((p) => p[0] * side > 0.062);
    return bounds(pts).center;
  });
  const bottomBracketFile = pedalBlocks[0].map((v, k) => (v + pedalBlocks[1][k]) / 2);

  // 3. File space → bike space: turn half a turn about Y (the file faces −Z), scale, move.
  const scale = WHEEL_RADIUS / ((front.radius + rear.radius) / 2);
  const ground = Math.min(front.ground, rear.ground);
  const toBike = (p) => [
    -(p[0] - bottomBracketFile[0]) * scale,
    (p[1] - ground) * scale,
    -(p[2] - bottomBracketFile[2]) * scale + BOTTOM_BRACKET_Z,
  ];
  const toBikeDirection = (n) => [-n[0], n[1], -n[2]];

  const bottomBracket = toBike(bottomBracketFile);
  const rearAxle = toBike(rear.axle);
  const frontAxle = toBike(front.axle);

  // 4. Sort every triangle into a part.
  /** part name → list of { piece, triangle start } */
  const parts = {
    frame: [],
    steer: [],
    wheelFront: [],
    wheelRear: [],
    crank: [],
    pedalL: [],
    pedalR: [],
  };
  const frameMaterial = piece("Frame")[0].material;
  const add = (part, p, t, material = p.material) => parts[part].push({ piece: p, t, material });
  const centroid = (p, t) =>
    [0, 1, 2].map(
      (k) =>
        (p.attributes.POSITION[p.indices[t]][k] +
          p.attributes.POSITION[p.indices[t + 1]][k] +
          p.attributes.POSITION[p.indices[t + 2]][k]) /
        3,
    );
  const allTris = (p) => Array.from({ length: p.indices.length / 3 }, (_, i) => i * 3);

  for (const p of pieces) {
    switch (p.part) {
      case "Frame":
        // The fork: below the head tube and ahead of the down tube.
        for (const t of allTris(p)) {
          const [, y, z] = centroid(p, t);
          add(y < 0.555 && z < -0.27 ? "steer" : "frame", p, t);
        }
        break;
      case "FrontWheel":
      case "BackWheel": {
        const wheel = p.part === "FrontWheel" ? front : rear;
        const part = p.part === "FrontWheel" ? "wheelFront" : "wheelRear";
        const guard = p.part === "FrontWheel" ? "steer" : "frame";
        for (const c of wheel.comps) {
          // Tyres, rims, hubs and sprocket are centred on the axle; a mudguard is not.
          const offAxle = Math.hypot(c.center[1] - wheel.axle[1], c.center[2] - wheel.axle[2]);
          for (const t of c.tris) {
            if (offAxle > 0.05) add(guard, p, t, frameMaterial);
            else add(part, p, t);
          }
        }
        break;
      }
      case "FrontWireWheel":
        allTris(p).forEach((t) => add("wheelFront", p, t));
        break;
      case "BackWireWheel":
        allTris(p).forEach((t) => add("wheelRear", p, t));
        break;
      case "Rotary": {
        // The chainring turns with the cranks; the chain loop stays put.
        const comps = components(p.attributes.POSITION, p.indices);
        for (const tris of comps) {
          const pts = tris.flatMap((t) =>
            [0, 1, 2].map((j) => p.attributes.POSITION[p.indices[t + j]]),
          );
          const { lo, hi } = bounds(pts);
          const chain = hi[2] - lo[2] > 0.3;
          tris.forEach((t) => add(chain ? "frame" : "crank", p, t));
        }
        break;
      }
      case "Pedal":
        for (const t of allTris(p)) {
          const x = centroid(p, t)[0];
          // File +X is the rider's right once the bike is turned round.
          add(x > 0.062 ? "pedalR" : x < -0.062 ? "pedalL" : "crank", p, t);
        }
        break;
      case "Steering":
      case "Handle":
      case "Light.001":
        allTris(p).forEach((t) => add("steer", p, t));
        break;
      default: // Seat, and anything new
        allTris(p).forEach((t) => add("frame", p, t));
    }
  }

  // 5. Steering axis: the centre line of the head tube, measured off a side view of the file
  //    (it runs from z −0.300 at y 0.53 to z −0.2725 at y 0.62, leaning back about 0.29 rad).
  const headAngle = Math.atan2(0.0275, 0.09);
  const headBottomFile = [0, 0.53, -0.3];
  const headBottom = toBike(headBottomFile);

  // Crank: rotate so the right arm points straight down, the game's crank angle 0.
  const rightPedal = toBike(pedalBlocks[0]);
  const leftPedal = toBike(pedalBlocks[1]);
  const toRight = sub(rightPedal, bottomBracket);
  const crankLength = Math.hypot(toRight[1], toRight[2]);
  const crankTurn = -Math.atan2(-toRight[2], -toRight[1]);

  // 6. Node placement (bike space) and how each part's vertices map into its node.
  const steerLocal = (p) => rotateX(sub(p, headBottom), headAngle);
  const frontAxleLocal = steerLocal(frontAxle);
  const pedalLocal = (pedal) => rotateX(sub(pedal, bottomBracket), crankTurn);
  const layout = {
    frame: { position: [0, 0, 0], local: (p) => p },
    wheelRear: { position: rearAxle, local: (p) => sub(p, rearAxle) },
    crank: {
      position: bottomBracket,
      local: (p) => rotateX(sub(p, bottomBracket), crankTurn),
      turn: (n) => rotateX(n, crankTurn),
    },
    pedalR: { parent: "crank", position: pedalLocal(rightPedal), local: (p) => sub(p, rightPedal) },
    pedalL: { parent: "crank", position: pedalLocal(leftPedal), local: (p) => sub(p, leftPedal) },
    steer: {
      position: headBottom,
      rotationX: -headAngle,
      local: steerLocal,
      turn: (n) => rotateX(n, headAngle),
    },
    wheelFront: {
      parent: "steer",
      position: frontAxleLocal,
      local: (p) => sub(steerLocal(p), frontAxleLocal),
      turn: (n) => rotateX(n, headAngle),
    },
  };

  // 7. Build the new nodes and meshes, then drop the originals.
  const scene = root.listScenes()[0];
  for (const node of root.listNodes()) node.dispose();
  const bike = document.createNode("bike");
  scene.addChild(bike);
  const nodes = {};
  // Materials named after BIKE_MATERIALS are swapped for the game's own at load, so the frame
  // takes the wardrobe colour and the metal matches the rest of the game.
  const RENAME = {
    "Material.001": "frame",
    "Material.002": "tire",
    "Material.003": "tire",
    "Material.004": "chrome", // chainring and chain
    "Material.005": "chrome", // crank arms and pedals
    "Material.006": "chrome", // stem and bars
  };
  for (const material of root.listMaterials()) {
    const name = RENAME[material.getName()];
    if (name) material.setName(name);
  }

  for (const [name, entries] of Object.entries(parts)) {
    const spec = layout[name];
    const node = document.createNode(name).setTranslation(spec.position);
    if (spec.rotationX)
      node.setRotation([Math.sin(spec.rotationX / 2), 0, 0, Math.cos(spec.rotationX / 2)]);
    nodes[name] = node;
    const mesh = document.createMesh(name);
    // One primitive per (source piece, material).
    const groups = new Map();
    for (const e of entries) {
      const k = `${pieces.indexOf(e.piece)}|${e.material?.getName()}`;
      if (!groups.has(k)) groups.set(k, { piece: e.piece, material: e.material, tris: [] });
      groups.get(k).tris.push(e.t);
    }
    for (const { piece: p, material, tris } of groups.values()) {
      const remap = new Map();
      const indices = [];
      for (const t of tris) {
        for (let j = 0; j < 3; j++) {
          const i = p.indices[t + j];
          if (!remap.has(i)) remap.set(i, remap.size);
          indices.push(remap.get(i));
        }
      }
      const used = [...remap.keys()];
      const primitive = document.createPrimitive().setMaterial(material);
      for (const [semantic, values] of Object.entries(p.attributes)) {
        let out = used.map((i) => values[i]);
        if (semantic === "POSITION") out = out.map((v) => spec.local(toBike(v)));
        if (semantic === "NORMAL")
          out = out.map((v) => (spec.turn ?? ((n) => n))(toBikeDirection(v)));
        const size = values[0].length;
        const type = { 1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4" }[size];
        primitive.setAttribute(
          semantic,
          document
            .createAccessor()
            .setType(type)
            .setArray(new Float32Array(out.flat()))
            .setBuffer(buffer),
        );
      }
      const IndexArray = remap.size > 65535 ? Uint32Array : Uint16Array;
      primitive.setIndices(
        document
          .createAccessor()
          .setType("SCALAR")
          .setArray(new IndexArray(indices))
          .setBuffer(buffer),
      );
      mesh.addPrimitive(primitive);
    }
    node.setMesh(mesh);
  }
  for (const [name, node] of Object.entries(nodes))
    (layout[name].parent ? nodes[layout[name].parent] : bike).addChild(node);
  for (const mesh of root.listMeshes())
    if (!Object.values(nodes).some((n) => n.getMesh() === mesh)) mesh.dispose();
  for (const animation of root.listAnimations()) animation.dispose();

  await document.transform(prune({ keepLeaves: true }));
  await io.write(join(SRC, "models/bike.v1.glb"), document);

  // Bike points for src/game/bike/bikeGeometry.ts, which must match the model.
  const handle = piece("Handle")[0]
    .attributes.POSITION.filter((p) => p[0] < 0)
    .map(toBike);
  const grip = bounds(handle).center;
  const seat = bounds(piece("Seat")[0].attributes.POSITION.map(toBike));
  console.log("  + models/bike.v1.glb");
  console.log("    bike points (bikeGeometry.ts):", {
    scale: +scale.toFixed(4),
    headAngle: +headAngle.toFixed(3),
    bottomBracket: round(bottomBracket),
    rearAxle: round(rearAxle),
    frontAxle: round(frontAxle),
    headBottom: round(headBottom),
    forkAxleLocal: round(frontAxleLocal),
    saddleTop: round([0, seat.hi[1], seat.center[2]]),
    seatBack: round([0, seat.hi[1], seat.lo[2]]),
    crankLength: +crankLength.toFixed(3),
    pedalOffset: +Math.abs(rightPedal[0]).toFixed(3),
    gripLeftLocal: round(steerLocal(grip)),
    wheelbase: +(frontAxle[2] - rearAxle[2]).toFixed(3),
  });
}

const only = process.argv[2];
if (!only || only === "rider") await prepareRider();
if (!only || only === "bike") await prepareBike();
if (!only || only === "nature") await prepareNature(io, SRC);
if (!only || only === "props") await prepareProps(io, SRC);
