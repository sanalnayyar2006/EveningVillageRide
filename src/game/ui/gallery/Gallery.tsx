"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Kbd } from "@/components/Kbd";
import { MOMENTS } from "@/game/moments/moments";
import { useGalleryStore } from "@/store/galleryStore";
import { totalStars, useJournalStore } from "@/store/journalStore";
import { usePlayerStore } from "@/store/playerStore";
import { Stars } from "../Stars";
import { formatTaken } from "./photoFormat";
import { PhotoList } from "./PhotoList";
import { PhotoViewer } from "./PhotoViewer";

type View = "album" | "list";

const TAB =
  "font-display text-3xl transition-colors focus-visible:outline-2 focus-visible:outline-dusk-200";

/** The photo album and the photo list. The ride is paused while it is open. */
export function Gallery() {
  const open = usePlayerStore((s) => s.state === "viewingGallery");
  // Album only exists while open, so it starts fresh (back on the grid) every time.
  return <AnimatePresence>{open && <Album key="album" />}</AnimatePresence>;
}

function Album() {
  const photos = useGalleryStore((s) => s.photos);
  const remove = useGalleryStore((s) => s.remove);
  const found = useJournalStore((s) => Object.keys(s.best).length);
  const stars = useJournalStore(totalStars);
  const [view, setView] = useState<View>("album");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const index = photos.findIndex((p) => p.id === selectedId);
  const selected = index >= 0 ? photos[index] : null;
  const step = (by: number) => {
    if (photos.length === 0) return;
    setSelectedId(photos[(index + by + photos.length) % photos.length]!.id);
  };
  const close = () => usePlayerStore.getState().transition("cycling");

  const deleteSelected = () => {
    if (!selected) return;
    // Move on to the next photo, or back to the grid after the last one.
    const next = photos[index + 1] ?? photos[index - 1] ?? null;
    void remove(selected.id);
    setSelectedId(next?.id ?? null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        // Handled here, so the pause menu leaves it alone.
        e.preventDefault();
        if (selected) setSelectedId(null);
        else close();
      } else if (selected && e.code === "ArrowLeft") step(-1);
      else if (selected && e.code === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <motion.section
      aria-label="Photo album"
      className="absolute inset-0 overflow-hidden bg-dusk-900/85 text-dusk-50 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="flex h-full flex-col p-8">
        <header className="mb-6 flex items-baseline justify-between">
          <div>
            <div className="flex items-baseline gap-5" role="tablist" aria-label="Album view">
              {(["album", "list"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={view === tab}
                  className={`${TAB} ${view === tab ? "text-dusk-50" : "text-dusk-50/40 hover:text-dusk-50/70"}`}
                  onClick={() => setView(tab)}
                >
                  {tab === "album" ? "Album" : "Photo list"}
                </button>
              ))}
            </div>
            <p className="text-sm text-dusk-100/70 tabular-nums">
              {view === "album"
                ? photos.length === 1
                  ? "1 photo"
                  : `${photos.length} photos`
                : `${found} of ${MOMENTS.length} moments found · ${stars} of ${MOMENTS.length * 3} stars`}
            </p>
          </div>
          <button
            type="button"
            className="flex items-center gap-2 rounded-full border border-dusk-50/25 px-4 py-1.5 text-sm hover:bg-dusk-50/10"
            onClick={close}
          >
            Back to the ride <Kbd>G</Kbd>
          </button>
        </header>

        {view === "list" ? (
          <PhotoList onOpenPhoto={setSelectedId} />
        ) : photos.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-dusk-100/80">
            <p className="font-display text-xl">No photos yet</p>
            <p className="flex items-center gap-1.5 text-sm">
              Press <Kbd>C</Kbd> while riding to stop and take out your phone.
            </p>
          </div>
        ) : (
          <ul className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4 overflow-y-auto pb-4">
            {photos.map((photo) => (
              <li key={photo.id}>
                <button
                  type="button"
                  className="group block w-full text-left focus-visible:outline-2 focus-visible:outline-dusk-200"
                  onClick={() => setSelectedId(photo.id)}
                >
                  <img
                    src={photo.thumbnailUrl}
                    alt={photo.place}
                    className="aspect-video w-full rounded-md object-cover shadow-lg transition-transform group-hover:scale-[1.02]"
                  />
                  <span className="mt-1.5 flex items-center justify-between gap-2 text-sm">
                    {photo.place}
                    {photo.moments?.length ? (
                      <Stars stars={Math.max(...photo.moments.map((m) => m.stars))} />
                    ) : null}
                  </span>
                  <span className="block text-xs text-dusk-100/60">
                    {formatTaken(photo.takenAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <AnimatePresence>
        {selected && (
          <PhotoViewer
            key={selected.id}
            photo={selected}
            position={`${index + 1} / ${photos.length}`}
            onPrevious={() => step(-1)}
            onNext={() => step(1)}
            onDelete={deleteSelected}
            onClose={() => setSelectedId(null)}
          />
        )}
      </AnimatePresence>
    </motion.section>
  );
}
