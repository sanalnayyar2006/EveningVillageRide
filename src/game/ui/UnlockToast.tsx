"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Kbd } from "@/components/Kbd";
import { ALL_UNLOCKS } from "@/game/unlocks/unlocks";
import { useGameStore } from "@/store/gameStore";
import { earnedFrom, useJournalStore } from "@/store/journalStore";
import { usePlayerStore } from "@/store/playerStore";
import { useWardrobeStore } from "@/store/wardrobeStore";

const SHOW_MS = 4500;
/** Wait a moment after the phone goes away, so it doesn't land on top of the photo card. */
const SETTLE_MS = 800;

const KIND_LABEL = { bike: "New bicycle", outfit: "New clothes", filter: "New camera filter" };

/** Announces each bike, outfit and filter as it's earned, one at a time, while riding. */
export function UnlockToast() {
  const [queue, setQueue] = useState<string[]>([]);
  const riding = useGameStore((s) => s.phase === "playing");
  const cycling = usePlayerStore((s) => s.state === "cycling");

  useEffect(() => {
    if (!riding || !cycling) return;
    const check = () => {
      const fresh = useWardrobeStore
        .getState()
        .takeNewUnlocks(earnedFrom(useJournalStore.getState()));
      if (fresh.length > 0) setQueue((q) => [...q, ...fresh]);
    };
    const timer = window.setTimeout(check, SETTLE_MS);
    const unsubscribe = useJournalStore.subscribe(check);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [riding, cycling]);

  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(() => setQueue((q) => q.slice(1)), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [current]);

  const unlock = ALL_UNLOCKS.find(({ item }) => item.id === current);
  return (
    <AnimatePresence>
      {unlock && cycling && (
        <motion.div
          key={unlock.item.id}
          role="status"
          className="pointer-events-none absolute right-6 top-6 w-72 rounded-lg bg-dusk-900/80 px-4 py-3 text-dusk-50 shadow-2xl backdrop-blur-sm"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.4 } }}
        >
          <p className="text-xs text-dusk-200">{KIND_LABEL[unlock.kind]}</p>
          <p className="font-display text-lg leading-tight">{unlock.item.name}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-dusk-100/75">
            Pick it under Bike &amp; camera <Kbd>Esc</Kbd>
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
