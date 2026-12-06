"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import { Kbd } from "@/components/Kbd";
import { GATE } from "@/game/world/data/structures";
import { useGameEvent } from "@/hooks/useGameEvent";
import { useBikeStore } from "@/store/bikeStore";
import { useGalleryStore } from "@/store/galleryStore";
import { useGameStore } from "@/store/gameStore";
import { GUIDE_STEPS, useGuideStore, type GuideStep } from "@/store/guideStore";
import { useJournalStore } from "@/store/journalStore";
import { usePhotoStore } from "@/store/photoStore";
import { usePlayerStore } from "@/store/playerStore";

const STEPS: Record<GuideStep, { keys: string[]; text: string }> = {
  ride: { keys: ["W"], text: "Pedal up the highway to the village gate" },
  bell: { keys: ["B"], text: "Ring your bell to say hello" },
  phone: { keys: ["C"], text: "Stop and take out your phone" },
  shutter: { keys: ["Click"], text: "Frame something you like and take a photo" },
  album: { keys: ["G"], text: "Open the album to see your photo list" },
};

/** Close enough to the gate to count as there (m). */
const AT_GATE = 14;
const CHECK_MS = 300;
/** The last step is only a pointer; it lets itself go if ignored. */
const ALBUM_STEP_MS = 15_000;

/**
 * The first minute of a first ride: one small instruction at a time, each
 * ticked off by doing it. Players who already have photos never see it.
 */
export function Guide() {
  const step = useGuideStore((s) => s.step);
  const playing = useGameStore((s) => s.phase === "playing");
  const player = usePlayerStore((s) => s.state);
  const photos = useGalleryStore((s) => s.photos.length);
  const found = useJournalStore((s) => Object.keys(s.best).length);
  // The viewfinder writes the place name in the top-left corner, where this card usually sits.
  const viewfinder = usePhotoStore((s) => s.hud.ready);

  // Someone who has already taken photos doesn't need showing round.
  useEffect(() => {
    if (step === "ride" && (photos > 0 || found > 0)) useGuideStore.getState().finish();
  }, [step, photos, found]);

  useEffect(() => {
    if (step !== "ride" || !playing) return;
    const timer = window.setInterval(() => {
      const { x, z } = useBikeStore.getState().telemetry;
      if (Math.hypot(x - GATE.x, z - GATE.z) < AT_GATE) useGuideStore.getState().complete("ride");
    }, CHECK_MS);
    return () => window.clearInterval(timer);
  }, [step, playing]);

  useEffect(
    () =>
      usePhotoStore.subscribe((s) => {
        if (s.hud.ready) useGuideStore.getState().complete("phone");
      }),
    [],
  );

  useEffect(() => {
    if (player === "viewingGallery") useGuideStore.getState().complete("album");
  }, [player]);

  useEffect(() => {
    if (step !== "album") return;
    const timer = window.setTimeout(() => useGuideStore.getState().finish(), ALBUM_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [step]);

  useGameEvent("bike:bell", () => useGuideStore.getState().complete("bell"));
  useGameEvent("photo:taken", () => useGuideStore.getState().complete("shutter"));

  const visible =
    step !== null &&
    playing &&
    (player === "cycling" || player === "stopping" || player === "takingPhoto");
  return (
    <AnimatePresence mode="wait">
      {visible && (
        <motion.div
          key={step}
          role="status"
          className={`pointer-events-none absolute left-8 max-w-xs rounded-lg bg-dusk-900/70 px-4 py-3 text-dusk-50 shadow-xl backdrop-blur-sm transition-[top] duration-300 ${viewfinder ? "top-32" : "top-20"}`}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0, transition: { delay: 0.4, duration: 0.4 } }}
          exit={{ opacity: 0, transition: { duration: 0.3 } }}
        >
          <p className="text-xs text-dusk-200 tabular-nums">
            Getting started · {GUIDE_STEPS.indexOf(step) + 1} of {GUIDE_STEPS.length}
          </p>
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span className="flex gap-1">
              {STEPS[step].keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
            </span>
            {STEPS[step].text}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
