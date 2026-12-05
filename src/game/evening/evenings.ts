import { mulberry32 } from "@/utils/math";

export type EveningKind = "clear" | "drizzle" | "fog" | "diwali" | "holi";

/** How an evening changes the light, on top of the golden-hour-to-dusk blend. */
export interface EveningLook {
  /** Multiplies the sun's strength: cloud cover. */
  sun: number;
  /** Multiplies the sky's fill light. */
  fill: number;
  /** Pulls sky, fog and water colours towards a grey, by `amount` (0..1). */
  overcast?: { color: string; amount: number };
  /** Fog distances [near, far] at golden hour and at dusk, replacing the usual haze. */
  fog?: { golden: [number, number]; dusk: [number, number] };
  /** Fog so thick the sky and far hills vanish into it. */
  whiteout?: boolean;
  sky?: { turbidity: number; rayleigh: number };
  /** Multiplies lamp and window glow. */
  glow: number;
}

export interface Evening {
  kind: EveningKind;
  title: string;
  /** One line for the title screen. */
  blurb: string;
  look: EveningLook;
}

export const EVENINGS: Record<EveningKind, Evening> = {
  clear: {
    kind: "clear",
    title: "A clear evening",
    blurb: "Long shadows, a warm sky, and the snow peaks catching the last light.",
    look: { sun: 1, fill: 1, glow: 1 },
  },
  drizzle: {
    kind: "drizzle",
    title: "Monsoon drizzle",
    blurb: "A soft rain with the sun breaking through. Watch the east for a rainbow.",
    look: {
      sun: 0.45,
      fill: 0.9,
      overcast: { color: "#a9a7a6", amount: 0.45 },
      fog: { golden: [35, 190], dusk: [25, 150] },
      sky: { turbidity: 20, rayleigh: 1.2 },
      glow: 1.1,
    },
  },
  fog: {
    kind: "fog",
    title: "Valley fog",
    blurb: "Mist rolls up from the valley and the village shrinks to a few lanes.",
    look: {
      sun: 0.4,
      fill: 1.05,
      overcast: { color: "#d4c6ba", amount: 0.6 },
      fog: { golden: [3, 60], dusk: [2, 45] },
      whiteout: true,
      glow: 1.25,
    },
  },
  diwali: {
    kind: "diwali",
    title: "Diwali",
    blurb: "Every roof is lined with diyas, and after dark the rockets go up.",
    look: { sun: 1, fill: 1, glow: 1.4 },
  },
  holi: {
    kind: "holi",
    title: "Holi",
    blurb: "The village is out in the lanes, throwing colour at anyone who rides past.",
    look: { sun: 1.05, fill: 1.05, glow: 1 },
  },
};

/** A week's evenings, shuffled afresh each week: every kind turns up at least once. */
const WEEK: readonly EveningKind[] = [
  "clear",
  "clear",
  "drizzle",
  "fog",
  "clear",
  "diwali",
  "holi",
];

/** Days since 1 Jan 1970 in the player's own calendar, so the day turns at their midnight. */
export const localDay = (date: Date) =>
  Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);

/** "2026-12-05" in the player's own calendar. */
export function dateKey(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The evening it is on a given day: the same for everyone, all day. */
export function eveningOn(date = new Date()): EveningKind {
  const day = localDay(date);
  const week = Math.floor(day / 7);
  const order = [...WEEK];
  const random = mulberry32(week * 9_973 + 17);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order[day - week * 7]!;
}

export const isEveningKind = (value: unknown): value is EveningKind =>
  typeof value === "string" && value in EVENINGS;
