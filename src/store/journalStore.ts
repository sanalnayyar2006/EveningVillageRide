import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { MomentScore, Stars } from "@/game/moments/judge";
import type { MomentId } from "@/game/moments/moments";
import type { Earned } from "@/game/unlocks/unlocks";

/** The best photo of one moment so far. */
export interface BestShot {
  stars: Exclude<Stars, 0>;
  photoId: string;
}

/** What a new photo changed on the photo list. */
export type Progress = "first" | "better" | "same";

interface JournalStore {
  best: Partial<Record<MomentId, BestShot>>;
  /** Days ("2026-12-05") the daily photo was taken. */
  dailyDone: string[];
  /** Keep the photo as a moment's best if it beats what's there. */
  record: (photoId: string, score: MomentScore) => Progress;
  /** Mark a day's daily photo done; false if it already was. */
  recordDaily: (day: string) => boolean;
}

/**
 * The photo list's progress: each moment's best photo, and the days the
 * daily photo was taken. Kept apart from the album, so deleting a photo never
 * takes away stars already earned.
 */
export const useJournalStore = create<JournalStore>()(
  persist(
    (set, get) => ({
      best: {},
      dailyDone: [],
      record: (photoId, { id, stars }) => {
        const previous = get().best[id];
        if (stars === 0 || (previous && previous.stars >= stars)) return "same";
        set((s) => ({ best: { ...s.best, [id]: { stars, photoId } } }));
        return previous ? "better" : "first";
      },
      recordDaily: (day) => {
        if (get().dailyDone.includes(day)) return false;
        set((s) => ({ dailyDone: [...s.dailyDone, day] }));
        return true;
      },
    }),
    {
      name: "evr:journal",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ best, dailyDone }) => ({ best, dailyDone }),
    },
  ),
);

type JournalState = Pick<JournalStore, "best" | "dailyDone">;

/** Stars earned across the whole photo list. */
export const totalStars = (s: JournalState) =>
  Object.values(s.best).reduce((sum, shot) => sum + shot.stars, 0);

/** Everything unlocks are earned with. */
export const earnedFrom = (s: JournalState): Earned => ({
  stars: totalStars(s),
  dailies: s.dailyDone.length,
});
