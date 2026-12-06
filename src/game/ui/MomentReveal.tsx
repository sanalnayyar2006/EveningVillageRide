"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { dailyStreak } from "@/game/moments/daily";
import { MOMENTS, momentById } from "@/game/moments/moments";
import { useJournalStore } from "@/store/journalStore";
import { usePhotoStore, type LastShot } from "@/store/photoStore";
import { Stars } from "./Stars";

const SHOW_MS = 5500;

const HEADLINE = {
  first: "New on your list",
  better: "Your best yet",
  same: "Already on your list",
} as const;

/** After the shutter: which photo-list moment the shot caught, its stars, and what to try next. */
export function MomentReveal() {
  const shot = usePhotoStore((s) => s.lastShot);
  /** The shot whose card has timed out; a new shot brings the card back. */
  const [doneId, setDoneId] = useState<string | null>(null);

  useEffect(() => {
    if (!shot?.moment) return;
    const timer = window.setTimeout(() => setDoneId(shot.id), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [shot]);

  const shown = shot?.moment && shot.id !== doneId ? shot : null;
  return (
    <AnimatePresence>
      {shown?.moment && <Card key={shown.id} moment={shown.moment} daily={shown.daily} />}
    </AnimatePresence>
  );
}

function Card({ moment, daily }: { moment: NonNullable<LastShot["moment"]>; daily: boolean }) {
  const { score, progress, also } = moment;
  const found = useJournalStore((s) => Object.keys(s.best).length);
  const streak = useJournalStore((s) => dailyStreak(s.dailyDone));

  return (
    <motion.div
      className="pointer-events-none absolute bottom-28 left-1/2 w-[min(30rem,80%)] -translate-x-1/2 rounded-lg bg-dusk-900/80 px-5 py-3 text-center text-dusk-50 shadow-2xl backdrop-blur-sm"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0, transition: { delay: 0.3, duration: 0.4 } }}
      exit={{ opacity: 0, transition: { duration: 0.5 } }}
    >
      <p className="text-xs text-dusk-200">{HEADLINE[progress]}</p>
      <p className="font-display text-xl">{momentById(score.id).title}</p>
      <Stars stars={score.stars} animate className="mt-1 text-xl" />
      <p className="mt-1.5 text-sm text-dusk-100/85">
        {[...score.praise, ...score.tips.slice(0, 1)].join(" · ")}
      </p>
      {daily && (
        <p className="mt-2 text-sm text-dusk-200">
          Today&apos;s photo, done{streak > 1 ? ` · ${streak} days in a row` : ""}
        </p>
      )}
      {also.length > 0 && (
        <p className="mt-2 text-sm text-dusk-200">
          Also caught: {also.map((id) => momentById(id).title).join(", ")}
        </p>
      )}
      {progress === "first" && (
        <p className="mt-2 text-xs text-dusk-100/60 tabular-nums">
          {found} of {MOMENTS.length} moments found
        </p>
      )}
    </motion.div>
  );
}
