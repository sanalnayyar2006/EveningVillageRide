"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { EVENINGS } from "@/game/evening/evenings";
import {
  eveningFor,
  loadRide,
  resumeRide,
  startNewRide,
  type RideSave,
} from "@/game/save/rideSave";
import { DEFAULT_PLACE, landmarkAt } from "@/game/world/data/landmarks";
import { useGameStore } from "@/store/gameStore";
import { useGuideStore } from "@/store/guideStore";
import { DailyLine } from "./DailyLine";
import { MenuButton } from "./MenuButton";
import { SettingsPanel } from "./SettingsPanel";
import { WardrobePanel } from "./WardrobePanel";

/** "Hill Temple, at sunset · Diwali": where and when a saved ride left off. */
function describeRide(ride: RideSave): string {
  const place = landmarkAt(ride.x, ride.z)?.name ?? DEFAULT_PLACE;
  const light =
    ride.dayProgress < 0.35 ? "golden hour" : ride.dayProgress < 0.75 ? "sunset" : "dusk";
  const evening =
    ride.evening && ride.evening !== "clear" ? ` · ${EVENINGS[ride.evening].title}` : "";
  return `${place}, at ${light}${evening}`;
}

/** The first thing you see once the village has loaded, with the scene softly behind it. */
export function TitleScreen() {
  const visible = useGameStore((s) => s.phase === "title");
  const setPhase = useGameStore((s) => s.setPhase);
  const [view, setView] = useState<"main" | "settings" | "wardrobe">("main");
  // Read once on mount: the save only changes while riding, after this screen has gone.
  const [saved] = useState(loadRide);
  const firstRide = useGuideStore((s) => s.step !== null);
  const tonight = EVENINGS[eveningFor(firstRide)];

  const begin = (resume: boolean) => {
    if (resume && saved) resumeRide(saved);
    else startNewRide();
    setPhase("playing");
  };

  useEffect(() => {
    if (!visible || view !== "main") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Enter") begin(saved !== null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="title"
          // Centred while it fits; on a short window it scrolls instead of cutting off top and bottom.
          className="absolute inset-0 z-40 flex items-start overflow-y-auto bg-gradient-to-r from-dusk-900/90 via-dusk-900/55 to-transparent px-16 text-dusk-50 *:my-auto *:py-8"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 1.2 } }}
          exit={{ opacity: 0, transition: { duration: 0.8 } }}
        >
          {view === "settings" ? (
            <SettingsPanel onBack={() => setView("main")} />
          ) : view === "wardrobe" ? (
            <WardrobePanel onBack={() => setView("main")} />
          ) : (
            <div className="w-full max-w-sm">
              <h1 className="font-display text-4xl leading-tight [@media(min-height:760px)]:text-5xl">
                Evening Village Ride
              </h1>
              <p className="mt-3 text-dusk-100/80">
                A slow bicycle ride through a Kangra village as the sun goes down. Take your time,
                and take a few photos.
              </p>
              <div className="mt-5 space-y-4 [@media(min-height:760px)]:mt-8">
                <div>
                  <p className="text-xs uppercase tracking-widest text-dusk-100/60">Tonight</p>
                  <p className="mt-0.5">{tonight.title}</p>
                  <p className="text-sm text-dusk-100/70">{tonight.blurb}</p>
                </div>
                <DailyLine />
              </div>
              <div className="mt-6 space-y-3 [@media(min-height:760px)]:mt-8">
                {saved && (
                  <MenuButton primary onClick={() => begin(true)} hint={describeRide(saved)}>
                    Continue the ride
                  </MenuButton>
                )}
                <MenuButton primary={!saved} onClick={() => begin(false)}>
                  {saved ? "Start a new ride" : "Start riding"}
                </MenuButton>
                <MenuButton onClick={() => setView("wardrobe")}>Bike &amp; camera</MenuButton>
                <MenuButton onClick={() => setView("settings")}>Settings</MenuButton>
              </div>
              <p className="mt-6 text-xs text-dusk-100/60 [@media(min-height:760px)]:mt-8">
                Press Enter to {saved ? "continue" : "start"}
              </p>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
