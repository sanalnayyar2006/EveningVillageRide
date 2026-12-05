/**
 * Things to earn with stars from the photo list (and, for one, with daily
 * photos): bicycles, clothes for the rider and filters for the phone camera.
 * All cosmetic; the bike rides the same whichever you pick.
 */

/** What you've earned so far. */
export interface Earned {
  stars: number;
  dailies: number;
}

interface UnlockBase<Id extends string> {
  id: Id;
  name: string;
  description: string;
  /** What it takes; nothing means you start with it. */
  needs?: Partial<Earned>;
}

export type BikeId = "roadster" | "basket" | "milkman";
export type OutfitId = "blueKurta" | "saffronKurta" | "topi";
export type FilterId = "none" | "warm" | "mono" | "postcard";

export interface BikeStyle extends UnlockBase<BikeId> {
  frame: string;
  extra?: "basket" | "milkCans";
}

export interface Outfit extends UnlockBase<OutfitId> {
  kurta: string;
  pajama: string;
  scarf: string;
  topi?: boolean;
}

export interface PhotoFilter extends UnlockBase<FilterId> {
  /** A CSS filter: previewed on the live view and baked into the saved photo. */
  css: string;
}

export const BIKES: readonly BikeStyle[] = [
  {
    id: "roadster",
    name: "Black roadster",
    description: "The family bike: heavy, upright and impossible to break.",
    frame: "#121212",
  },
  {
    id: "basket",
    name: "Green roadster",
    description: "Bottle green, with a wicker basket on the handlebars.",
    frame: "#1f4a33",
    extra: "basket",
    needs: { stars: 8 },
  },
  {
    id: "milkman",
    name: "Milkman's bike",
    description: "Sky blue, with two milk cans hanging off the carrier.",
    frame: "#4f7fa6",
    extra: "milkCans",
    needs: { stars: 20 },
  },
];

export const OUTFITS: readonly Outfit[] = [
  {
    id: "blueKurta",
    name: "Blue kurta",
    description: "A cotton kurta and a red scarf against the evening chill.",
    kurta: "#4f86b0",
    pajama: "#ece4d4",
    scarf: "#d9472b",
  },
  {
    id: "saffronKurta",
    name: "Saffron kurta",
    description: "Bright enough to be seen from the temple steps.",
    kurta: "#e08a2e",
    pajama: "#f1e9da",
    scarf: "#7a2d5c",
    needs: { stars: 4 },
  },
  {
    id: "topi",
    name: "Himachali topi",
    description: "A white kurta and the round felt cap with its embroidered band.",
    kurta: "#efe9de",
    pajama: "#e6dccb",
    scarf: "#2f5d50",
    topi: true,
    needs: { stars: 14 },
  },
];

export const FILTERS: readonly PhotoFilter[] = [
  { id: "none", name: "No filter", description: "The evening as it is.", css: "none" },
  {
    id: "warm",
    name: "Warm film",
    description: "A little more gold, like an old film camera.",
    css: "sepia(0.25) saturate(1.25) contrast(1.05)",
    needs: { stars: 2 },
  },
  {
    id: "mono",
    name: "Black and white",
    description: "Just light and shadow.",
    css: "grayscale(1) contrast(1.12)",
    needs: { stars: 10 },
  },
  {
    id: "postcard",
    name: "Faded postcard",
    description: "Soft and sun-bleached, like a card from the bazaar.",
    css: "sepia(0.35) contrast(0.88) brightness(1.06) saturate(0.85)",
    needs: { dailies: 3 },
  },
];

export const bikeById = (id: BikeId) => BIKES.find((b) => b.id === id)!;
export const outfitById = (id: OutfitId) => OUTFITS.find((o) => o.id === id)!;
export const filterById = (id: FilterId) => FILTERS.find((f) => f.id === id)!;

export const isUnlocked = ({ needs }: UnlockBase<string>, earned: Earned) =>
  (needs?.stars ?? 0) <= earned.stars && (needs?.dailies ?? 0) <= earned.dailies;

/** "8 stars", "3 daily photos": what's still needed, for a locked item. */
export function describeNeeds({ needs }: UnlockBase<string>): string {
  const parts: string[] = [];
  if (needs?.stars) parts.push(`${needs.stars} stars`);
  if (needs?.dailies) parts.push(`${needs.dailies} daily photos`);
  return parts.join(" and ");
}

/** Every unlock, with the kind of thing it is. */
export const ALL_UNLOCKS = [
  ...BIKES.map((item) => ({ kind: "bike" as const, item })),
  ...OUTFITS.map((item) => ({ kind: "outfit" as const, item })),
  ...FILTERS.map((item) => ({ kind: "filter" as const, item })),
];
