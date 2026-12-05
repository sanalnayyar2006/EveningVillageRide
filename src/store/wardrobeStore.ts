import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  ALL_UNLOCKS,
  FILTERS,
  isUnlocked,
  type BikeId,
  type Earned,
  type FilterId,
  type OutfitId,
} from "@/game/unlocks/unlocks";

interface WardrobeStore {
  bike: BikeId;
  outfit: OutfitId;
  filter: FilterId;
  /** Unlocks the player has already been told about. */
  announced: string[];
  setBike: (bike: BikeId) => void;
  setOutfit: (outfit: OutfitId) => void;
  setFilter: (filter: FilterId) => void;
  /** Step to the next filter the player has earned. */
  cycleFilter: (earned: Earned) => void;
  /** Unlocks earned but not yet announced; marks them announced. */
  takeNewUnlocks: (earned: Earned) => string[];
}

/** The bike, clothes and camera filter the player has picked. Saved. */
export const useWardrobeStore = create<WardrobeStore>()(
  persist(
    (set, get) => ({
      bike: "roadster",
      outfit: "blueKurta",
      filter: "none",
      announced: [],
      setBike: (bike) => set({ bike }),
      setOutfit: (outfit) => set({ outfit }),
      setFilter: (filter) => set({ filter }),
      cycleFilter: (earned) => {
        const open = FILTERS.filter((f) => isUnlocked(f, earned));
        const at = open.findIndex((f) => f.id === get().filter);
        set({ filter: open[(at + 1) % open.length]!.id });
      },
      takeNewUnlocks: (earned) => {
        const { announced } = get();
        const fresh = ALL_UNLOCKS.filter(
          ({ item }) => item.needs && isUnlocked(item, earned) && !announced.includes(item.id),
        ).map(({ item }) => item.id);
        if (fresh.length > 0) set({ announced: [...announced, ...fresh] });
        return fresh;
      },
    }),
    {
      name: "evr:wardrobe",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ bike, outfit, filter, announced }) => ({ bike, outfit, filter, announced }),
    },
  ),
);
