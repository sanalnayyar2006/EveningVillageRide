"use client";

import { Sky } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { Color, Vector3, type DirectionalLight, type Fog, type HemisphereLight } from "three";
import { ambient } from "@/game/ambient/ambientState";
import { EVENINGS, type EveningLook } from "@/game/evening/evenings";
import { waterUniforms } from "@/game/world/waterShader";
import { qualityFor } from "@/game/core/quality";
import { WORLD_MATERIALS } from "@/game/world/worldMaterials";
import { useBikeStore } from "@/store/bikeStore";
import { useEveningStore } from "@/store/eveningStore";
import { useSettingsStore } from "@/store/settingsStore";
import { smoothstep } from "@/utils/math";
import {
  DUSK,
  ENVIRONMENT,
  GLOW,
  GOLDEN_HOUR as G,
  lightProgress,
  sunDirectionAt,
} from "./lightingConfig";
import { SkyEnvironment } from "./SkyEnvironment";

const GOLDEN_SUN = new Vector3(...G.sunDirection).normalize();
const SUN_DISTANCE = 120;
const SKY_SUN_POSITION = GOLDEN_SUN.clone().multiplyScalar(SUN_DISTANCE).toArray();
const SHADOW_EXTENT = G.shadowExtent;

/** One end of the evening, as colours and numbers ready to blend. */
interface LightEnd {
  sun: Color;
  sunIntensity: number;
  sky: Color;
  ground: Color;
  fill: number;
  fog: Color;
  fogNear: number;
  fogFar: number;
  water: Color;
}

/** Golden hour and dusk as they look on an evening with this weather. */
function lightEnds(look: EveningLook): { from: LightEnd; to: LightEnd } {
  const grey = new Color(look.overcast?.color ?? "#000");
  const amount = look.overcast?.amount ?? 0;
  const greyed = (hex: string) => new Color(hex).lerp(grey, amount);
  const end = (
    light: typeof G | typeof DUSK,
    fog: [number, number] | undefined,
    waterIntensity: number,
  ): LightEnd => ({
    sun: new Color(light.sunColor),
    sunIntensity: light.sunIntensity * look.sun,
    sky: greyed(light.skyColor),
    ground: new Color(light.groundColor),
    // Part of the fill now comes from the sky environment (SkyEnvironment).
    fill: light.hemisphereIntensity * look.fill * ENVIRONMENT.fillScale,
    fog: greyed(light.fogColor),
    fogNear: fog?.[0] ?? light.fogNear,
    fogFar: fog?.[1] ?? light.fogFar,
    water: greyed(light.waterSky).multiplyScalar(waterIntensity),
  });
  return {
    from: end(G, look.fog?.golden, G.waterSkyIntensity),
    to: end(DUSK, look.fog?.dusk, DUSK.waterSkyIntensity),
  };
}

// Rebuilt every frame as the sun moves.
const sunDirection = GOLDEN_SUN.clone();
const lightRight = new Vector3();
const lightUp = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Point the sun for evening progress 0..1: same compass bearing, sinking towards the hills. */
function sunAt(dayProgress: number, out: Vector3): Vector3 {
  sunDirectionAt(dayProgress, out);
  // The shadow camera's own axes, used to snap its movement to whole texels.
  lightRight.crossVectors(UP, out).normalize();
  lightUp.crossVectors(out, lightRight).normalize();
  return out;
}

sunAt(0, sunDirection);
const focus = new Vector3();
const snapped = new Vector3();

/**
 * Where the shadow camera should centre: the rider, rounded to whole shadow
 * texels so shadows don't shimmer as the camera follows.
 */
function snappedShadowCentre(point: Vector3, mapSize: number, out: Vector3): Vector3 {
  /** World size of one shadow-map pixel. */
  const texel = (SHADOW_EXTENT * 2) / mapSize;
  const right = Math.round(point.dot(lightRight) / texel) * texel;
  const up = Math.round(point.dot(lightUp) / texel) * texel;
  const depth = point.dot(sunDirection);
  return out
    .copy(lightRight)
    .multiplyScalar(right)
    .addScaledVector(lightUp, up)
    .addScaledVector(sunDirection, depth);
}

/**
 * Sun, sky, ambient fill and fog, slowly turning from golden hour to dusk, in
 * tonight's weather. Every light lives here.
 */
export function Lighting() {
  const look = EVENINGS[useEveningStore((s) => s.kind)].look;
  const { from, to } = useMemo(() => lightEnds(look), [look]);
  const skyLook = look.sky ?? G.sky;
  const shadows = useSettingsStore((s) => s.shadows);
  const { shadowMapSize } = qualityFor(useSettingsStore((s) => s.highQuality));
  const sun = useRef<DirectionalLight>(null);
  const fill = useRef<HemisphereLight>(null);
  const sky = useRef<ComponentRef<typeof Sky>>(null);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  // A new map size only takes effect once the old shadow map is thrown away.
  useEffect(() => {
    const light = sun.current;
    if (!light?.shadow.map) return;
    light.shadow.map.dispose();
    light.shadow.map = null;
  }, [shadowMapSize]);

  useFrame(() => {
    const light = sun.current;
    if (!light) return;
    const p = lightProgress(ambient.dayProgress);
    sunAt(ambient.dayProgress, sunDirection);

    light.color.lerpColors(from.sun, to.sun, p);
    light.intensity = from.sunIntensity + (to.sunIntensity - from.sunIntensity) * p;
    // The lower the sun, the more its shadows need pushing off surfaces to avoid acne stripes.
    light.shadow.normalBias = 0.04 + 0.1 * p;
    light.shadow.bias = -0.0004 - 0.0012 * p;
    if (fill.current) {
      fill.current.color.lerpColors(from.sky, to.sky, p);
      fill.current.groundColor.lerpColors(from.ground, to.ground, p);
      fill.current.intensity = from.fill + (to.fill - from.fill) * p;
    }
    const fog = scene.fog as Fog | null;
    if (fog) {
      fog.color.lerpColors(from.fog, to.fog, p);
      fog.near = from.fogNear + (to.fogNear - from.fogNear) * p;
      fog.far = from.fogFar + (to.fogFar - from.fogFar) * p;
      // In a whiteout the sky is hidden and the fog itself is the backdrop.
      if (scene.background instanceof Color) scene.background.copy(fog.color);
    }
    waterUniforms.uWaterSky.value.lerpColors(from.water, to.water, p);
    gl.toneMappingExposure = G.exposure + (DUSK.exposure - G.exposure) * p;
    sky.current?.material.uniforms.sunPosition?.value
      .copy(sunDirection)
      .multiplyScalar(SUN_DISTANCE);
    WORLD_MATERIALS.glow.emissiveIntensity =
      (GLOW.golden + (GLOW.dusk - GLOW.golden) * smoothstep(0.3, 1, ambient.dayProgress)) *
      look.glow;

    // The shadow map only covers a small square, so it travels with the rider.
    const { x, y, z } = useBikeStore.getState().telemetry;
    snappedShadowCentre(focus.set(x, y, z), shadowMapSize, snapped);
    light.position.copy(snapped).addScaledVector(sunDirection, SUN_DISTANCE);
    light.target.position.copy(snapped);
    light.target.updateMatrixWorld();
  });

  return (
    <>
      {look.whiteout ? (
        <color attach="background" args={[G.fogColor]} />
      ) : (
        <Sky
          ref={sky}
          distance={4500}
          sunPosition={SKY_SUN_POSITION}
          turbidity={skyLook.turbidity}
          rayleigh={skyLook.rayleigh}
          mieCoefficient={G.sky.mieCoefficient}
          mieDirectionalG={G.sky.mieDirectionalG}
        />
      )}
      <SkyEnvironment />
      <fog attach="fog" args={[G.fogColor, G.fogNear, G.fogFar]} />
      <hemisphereLight ref={fill} args={[G.skyColor, G.groundColor, G.hemisphereIntensity]} />
      <directionalLight
        ref={sun}
        color={G.sunColor}
        intensity={G.sunIntensity}
        castShadow={shadows}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-radius={G.shadowSoftness}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={300}
      />
    </>
  );
}
