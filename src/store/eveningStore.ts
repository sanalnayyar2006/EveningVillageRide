import { create } from "zustand";
import type { EveningKind } from "@/game/evening/evenings";

interface EveningStore {
  /** What kind of evening this ride is: set when a ride starts or resumes, saved with it. */
  kind: EveningKind;
  setKind: (kind: EveningKind) => void;
}

export const useEveningStore = create<EveningStore>()((set) => ({
  kind: "clear",
  setKind: (kind) => set({ kind }),
}));

/** Tonight's evening, for code that runs every frame. */
export const eveningKind = () => useEveningStore.getState().kind;
