"use client";

import { dateKey } from "@/game/evening/evenings";
import { DAILY_STARS, dailyMoment, dailyStreak } from "@/game/moments/daily";
import { momentById } from "@/game/moments/moments";
import { useJournalStore } from "@/store/journalStore";

/** Today's featured photo, whether it's done, and the streak. */
export function DailyLine() {
  const done = useJournalStore((s) => s.dailyDone.includes(dateKey()));
  const streak = useJournalStore((s) => dailyStreak(s.dailyDone));
  const moment = momentById(dailyMoment());

  return (
    <div>
      <p className="text-xs uppercase tracking-widest text-dusk-100/60">Today&apos;s photo</p>
      <p className="mt-0.5">
        {moment.title}{" "}
        <span className="text-sm text-dusk-100/70">
          {done ? "· done ✓" : `· ${DAILY_STARS} stars or more`}
        </span>
      </p>
      {streak > 1 && <p className="text-xs text-dusk-200 tabular-nums">{streak} days in a row</p>}
    </div>
  );
}
