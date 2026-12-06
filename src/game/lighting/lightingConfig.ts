import type { Vector3 } from "three";
import type { Vec3Tuple } from "@/types/game";
import { smoothstep } from "@/utils/math";

/** The light when the ride starts: golden hour, the sun low in the west-north-west. */
export const GOLDEN_HOUR = {
  /** Direction towards the sun: low in the west-north-west. */
  sunDirection: [-0.74, 0.065, -0.6] as Vec3Tuple,
  sunColor: "#ffb36b",
  sunIntensity: 4.8,
  skyColor: "#ffd4a3",
  groundColor: "#6b5236",
  hemisphereIntensity: 2.3,
  fogColor: "#d9a284",
  fogNear: 45,
  fogFar: 280,
  /** The sky the water mirrors, and how bright it is in scene light. */
  waterSky: "#e9b48c",
  waterSkyIntensity: 0.75,
  /** Three's Sky shader is very bright, so exposure is low and the lights compensate. */
  exposure: 0.6,
  sky: { turbidity: 12, rayleigh: 4, mieCoefficient: 0.008, mieDirectionalG: 0.82 },
  /** Half-size of the square the sun's shadow map covers. */
  shadowExtent: 45,
  /** Blur of shadow edges, in shadow-map texels. */
  shadowSoftness: 2.5,
} as const;

/**
 * Where the evening ends up after DUSK_SECONDS: the sun just below the hills,
 * a lilac sky, and lamps and windows doing most of the work. Lighting blends
 * from GOLDEN_HOUR to this as ambientState.dayProgress goes from 0 to 1.
 */
export const DUSK = {
  /** Just above the hills: any lower and the low-angle shadow map smears across walls. */
  sunElevation: 0.018,
  sunColor: "#ff6a3d",
  sunIntensity: 0.8,
  skyColor: "#9a8fc0",
  groundColor: "#3c3244",
  hemisphereIntensity: 1.25,
  fogColor: "#80748f",
  /** Evening haze closes in as the light goes. */
  fogNear: 30,
  fogFar: 210,
  waterSky: "#8a7fb4",
  waterSkyIntensity: 0.4,
  exposure: 0.72,
} as const;

/**
 * How far the light has turned from golden hour to dusk, for evening progress
 * 0..1: eased in and out, so the change is never noticeable from one minute
 * to the next.
 */
export const lightProgress = (dayProgress: number) => smoothstep(0, 1, dayProgress);

/** Towards the sun at evening progress 0..1: the same compass bearing, sinking towards the hills. */
export function sunDirectionAt(dayProgress: number, out: Vector3): Vector3 {
  const p = lightProgress(dayProgress);
  const [x, y, z] = GOLDEN_HOUR.sunDirection;
  const flat = Math.hypot(x, z);
  return out.set(x / flat, y + (DUSK.sunElevation - y) * p, z / flat).normalize();
}

/** Lamp and lit-window glow: dim against the sunset, bright once dusk falls. */
export const GLOW = { golden: 1.1, dusk: 3.2 } as const;

/** Bloom: only the brightest things (sun, lamps, windows) spill light. */
export const BLOOM = { threshold: 0.85, smoothing: 0.25, golden: 0.45, dusk: 1.1 } as const;

/** The final grade: a touch more colour and contrast, and darker corners. */
export const GRADE = {
  saturation: 0.08,
  contrast: 0.06,
  vignetteOffset: 0.32,
  vignetteDarkness: 0.4,
} as const;

/**
 * Image-based light from the sky (SkyEnvironment). Intensity at golden hour and at dusk;
 * the hemisphere fill is scaled by `fillScale` so the two together aren't brighter than the
 * fill alone used to be. `groundBrightness` scales the earth colour under the horizon.
 */
export const ENVIRONMENT = {
  golden: 0.25,
  dusk: 0.1,
  fillScale: 0.8,
  groundBrightness: 0.6,
} as const;
