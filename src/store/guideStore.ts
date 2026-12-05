import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** The first-minute guide, in order. */
export type GuideStep = "ride" | "bell" | "phone" | "shutter" | "album";

export const GUIDE_STEPS: readonly GuideStep[] = ["ride", "bell", "phone", "shutter", "album"];

interface GuideStore {
  /** The step on screen, or null once the guide is finished (or was never needed). */
  step: GuideStep | null;
  /** Move on, but only from `from`: steps finish in order, never by skipping ahead. */
  complete: (from: GuideStep) => void;
  finish: () => void;
}

/** Walks a new player through their first minute. Saved, so it only ever runs once. */
export const useGuideStore = create<GuideStore>()(
  persist(
    (set, get) => ({
      step: "ride",
      complete: (from) => {
        if (get().step !== from) return;
        const next = GUIDE_STEPS[GUIDE_STEPS.indexOf(from) + 1] ?? null;
        set({ step: next });
      },
      finish: () => set({ step: null }),
    }),
    { name: "evr:guide", version: 1, storage: createJSONStorage(() => localStorage) },
  ),
);
