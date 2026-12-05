import { Vector3 } from "three";
import { sunDirectionAt } from "@/game/lighting/lightingConfig";
import type { EveningKind } from "@/game/evening/evenings";
import { POND } from "@/game/world/data/layout";
import { BANYAN, CRICKET_PITCH, TEMPLE } from "@/game/world/data/structures";
import { heightAt } from "@/game/world/terrain";
import { ambient } from "@/game/ambient/ambientState";
import { provideSubjects } from "./subjects";

export type MomentId =
  | "sunset"
  | "peaks"
  | "train"
  | "highwayCow"
  | "kites"
  | "chai"
  | "elder"
  | "cricket"
  | "kidsCycling"
  | "goats"
  | "templeDusk"
  | "fireflies"
  | "rainbow"
  | "banyanMist"
  | "diyas"
  | "fireworks"
  | "holi";

/**
 * One of the evening's photos worth taking. A photo counts when the subject is
 * in frame, nothing is in the way and it fills at least `size.min` of the
 * photo's height; filling `size.good` earns the second star, and good framing
 * in golden or blue-hour light the third.
 */
export interface Moment {
  id: MomentId;
  title: string;
  /** Where (and when) to find it, shown on the photo list. */
  hint: string;
  size: { min: number; good: number };
  /** Far-off things (the sun, the mountains) aren't checked for anything in the way. */
  distant?: boolean;
  /** Only while this holds, given evening progress (0 golden hour, 1 dusk). */
  when?: (dayProgress: number) => boolean;
  /** Only on these kinds of evening. */
  on?: readonly EveningKind[];
  /** Never on these kinds of evening (the weather hides it). */
  off?: readonly EveningKind[];
}

export const MOMENTS: readonly Moment[] = [
  {
    id: "sunset",
    title: "The sun going down",
    hint: "Look west-north-west, over the hills, before it sinks behind them.",
    size: { min: 0, good: 0 },
    distant: true,
    when: (p) => p < 0.95,
    off: ["fog"],
  },
  {
    id: "peaks",
    title: "Snow on the Dhauladhar",
    hint: "The white peaks stand to the north, behind the village.",
    size: { min: 0.08, good: 0.2 },
    distant: true,
    off: ["fog"],
  },
  {
    id: "train",
    title: "The evening train",
    hint: "It runs along the south edge every few minutes. Listen for the horn.",
    size: { min: 0.06, good: 0.16 },
  },
  {
    id: "highwayCow",
    title: "Cow on the highway",
    hint: "One cow crosses the NH154 by the bazaar, slowly, back and forth.",
    size: { min: 0.08, good: 0.2 },
  },
  {
    id: "kites",
    title: "Kites over the terraces",
    hint: "Two kids fly kites from the bare terraces below the hospital.",
    size: { min: 0.02, good: 0.05 },
    off: ["drizzle"],
  },
  {
    id: "chai",
    title: "Chai being poured",
    hint: "Ramu pours from high above the glass at his tea stall. Wait for it.",
    size: { min: 0.1, good: 0.25 },
  },
  {
    id: "elder",
    title: "Evening at the banyan",
    hint: "An old man walks down to the bench under the banyan and sits a while.",
    size: { min: 0.1, good: 0.25 },
  },
  {
    id: "cricket",
    title: "Cricket after school",
    hint: "The match by the village school is still going.",
    size: { min: 0.06, good: 0.15 },
  },
  {
    id: "kidsCycling",
    title: "Kids racing their bikes",
    hint: "They race up and down the village road and round the east lane.",
    size: { min: 0.08, good: 0.2 },
  },
  {
    id: "goats",
    title: "Goats in the orchard",
    hint: "The goatherd's flock grazes between the fruit trees in the east.",
    size: { min: 0.04, good: 0.1 },
  },
  {
    id: "templeDusk",
    title: "The temple at dusk",
    hint: "Come back to the Hill Temple once the lamps are brighter than the sky.",
    size: { min: 0.15, good: 0.35 },
    when: (p) => p >= 0.6,
  },
  {
    id: "fireflies",
    title: "Fireflies at the pond",
    hint: "When it's nearly dark, the pond fills with fireflies.",
    size: { min: 0.12, good: 0.3 },
    when: (p) => p >= 0.72,
  },
  {
    id: "rainbow",
    title: "A monsoon rainbow",
    hint: "In a drizzle, turn your back to the sun and look east before the light goes.",
    size: { min: 0.2, good: 0.35 },
    distant: true,
    on: ["drizzle"],
    when: (p) => p < 0.55,
  },
  {
    id: "banyanMist",
    title: "The banyan in the mist",
    hint: "On a foggy evening the old banyan turns into a shadow. Get close enough to see it.",
    size: { min: 0.25, good: 0.5 },
    on: ["fog"],
  },
  {
    id: "diyas",
    title: "Diyas on the rooftops",
    hint: "On Diwali every house is lined with little lamps, brightest once the sun is down.",
    size: { min: 0.15, good: 0.35 },
    on: ["diwali"],
    when: (p) => p >= 0.4,
  },
  {
    id: "fireworks",
    title: "Rockets over the village",
    hint: "After dark on Diwali, rockets go up over the rooftops. Catch one as it bursts.",
    size: { min: 0.05, good: 0.12 },
    on: ["diwali"],
    when: (p) => p >= 0.45,
  },
  {
    id: "holi",
    title: "Holi colours",
    hint: "On Holi the kids throw coloured powder by the hand pump, near the pond road.",
    size: { min: 0.12, good: 0.3 },
    on: ["holi"],
  },
];

export const momentById = (id: MomentId) => MOMENTS.find((m) => m.id === id)!;

/** Moments that only happen on a special kind of evening. */
export const isSpecial = (moment: Moment) => moment.on !== undefined;

/** True if the moment can happen on this kind of evening at all. */
export const happensOn = (moment: Moment, evening: EveningKind) =>
  (!moment.on || moment.on.includes(evening)) && !moment.off?.includes(evening);

/** True if the moment can be photographed right now. */
export const isOnNow = (moment: Moment, evening: EveningKind, dayProgress: number) =>
  happensOn(moment, evening) && (!moment.when || moment.when(dayProgress));

// ---------------------------------------------------------------------------
// Subjects that don't move, or move with the sky rather than with a system.

const sun = new Vector3();
/** How far away the sun and mountains are treated as being, and how big they look from there. */
const SUN_DISTANCE = 1000;
const SUN_RADIUS = 30;

provideSubjects("sunset", (eye) => {
  sunDirectionAt(ambient.dayProgress, sun).multiplyScalar(SUN_DISTANCE).add(eye);
  return [{ x: sun.x, y: sun.y, z: sun.z, radius: SUN_RADIUS }];
});

/** The Dhauladhar rises out of the far horizon ring, due north (see world/Horizon). */
provideSubjects("peaks", () => [{ x: 0, y: 230, z: -820, radius: 120 }]);

/** The pitch, where the batter and bowler are; the fielders are scattered too wide to frame. */
provideSubjects("cricket", () => [
  {
    x: CRICKET_PITCH.x,
    y: heightAt(CRICKET_PITCH.x, CRICKET_PITCH.z) + 1,
    z: CRICKET_PITCH.z,
    radius: 2.5,
  },
]);

provideSubjects("templeDusk", () => [
  {
    x: TEMPLE.x,
    y: heightAt(TEMPLE.x, TEMPLE.z) + TEMPLE.spireHeight / 2,
    z: TEMPLE.z,
    radius: TEMPLE.spireHeight / 2,
    // The plinth's corner, measured from the middle.
    solid: Math.hypot(TEMPLE.plinth.w, TEMPLE.plinth.d) / 2,
  },
]);

provideSubjects("fireflies", () => [
  { x: POND.x, y: heightAt(POND.x, POND.z) + 1.2, z: POND.z, radius: POND.radius },
]);

/** The canopy; only the trunk is solid, so the ray may pass through the leaves to it. */
provideSubjects("banyanMist", () => [
  {
    x: BANYAN.x,
    y: heightAt(BANYAN.x, BANYAN.z) + 7,
    z: BANYAN.z,
    radius: BANYAN.canopyRadius * 0.75,
    solid: BANYAN.canopyRadius / 2,
  },
]);
