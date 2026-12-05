import { dateKey, localDay } from "@/game/evening/evenings";
import { mulberry32 } from "@/utils/math";
import { MOMENTS, type MomentId } from "./moments";

/** Stars the daily photo needs: a proper shot, not just a glimpse. */
export const DAILY_STARS = 2;

/**
 * Moments that can be the daily photo: ones that happen on every kind of
 * evening (so a resumed ride can always do it), leaving out the sun and the
 * peaks, which you catch without trying.
 */
const POOL: readonly MomentId[] = MOMENTS.filter(
  (m) => !m.on && !m.off && m.id !== "sunset" && m.id !== "peaks",
).map((m) => m.id);

/** Today's featured photo: the same for everyone, all day. */
export function dailyMoment(date = new Date()): MomentId {
  const random = mulberry32(localDay(date) * 7_919 + 3);
  // Throw away the first draw: it barely changes between neighbouring seeds.
  random();
  return POOL[Math.floor(random() * POOL.length)]!;
}

/**
 * Days in a row with the daily photo done, counting back from today; if
 * today's isn't done yet, the streak still stands from yesterday.
 */
export function dailyStreak(done: readonly string[], today = new Date()): number {
  const days = new Set(done);
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!days.has(dateKey(day))) day.setDate(day.getDate() - 1);
  let streak = 0;
  while (days.has(dateKey(day))) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  return streak;
}
