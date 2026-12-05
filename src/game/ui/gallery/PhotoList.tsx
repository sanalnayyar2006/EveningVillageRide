"use client";

import { dateKey, EVENINGS } from "@/game/evening/evenings";
import { dailyMoment } from "@/game/moments/daily";
import { happensOn, isSpecial, MOMENTS, type Moment } from "@/game/moments/moments";
import { useEveningStore } from "@/store/eveningStore";
import { useGalleryStore } from "@/store/galleryStore";
import { useJournalStore } from "@/store/journalStore";
import { Stars } from "../Stars";

const SECTIONS = [
  { title: "Every evening", moments: MOMENTS.filter((m) => !isSpecial(m)) },
  { title: "Special evenings", moments: MOMENTS.filter(isSpecial) },
];

const TAG = "rounded-full px-2 py-0.5 text-[11px] leading-none";

function MomentCard({
  moment,
  onOpenPhoto,
}: {
  moment: Moment;
  onOpenPhoto: (id: string) => void;
}) {
  const shot = useJournalStore((s) => s.best[moment.id]);
  const dailyDone = useJournalStore((s) => s.dailyDone.includes(dateKey()));
  const photo = useGalleryStore((s) => (shot ? s.photos.find((p) => p.id === shot.photoId) : null));
  const evening = useEveningStore((s) => s.kind);
  const tonight = happensOn(moment, evening);
  const daily = moment.id === dailyMoment();

  return (
    <li className="flex gap-3 rounded-lg bg-dusk-50/5 p-3">
      {photo ? (
        <button
          type="button"
          className="shrink-0 self-start focus-visible:outline-2 focus-visible:outline-dusk-200"
          onClick={() => onOpenPhoto(photo.id)}
          aria-label={`Open your photo of ${moment.title}`}
        >
          <img
            src={photo.thumbnailUrl}
            alt=""
            className="aspect-video w-28 rounded object-cover shadow"
          />
        </button>
      ) : (
        <div
          aria-hidden
          className="flex aspect-video w-28 shrink-0 self-start items-center justify-center rounded border border-dashed border-dusk-50/25 text-2xl text-dusk-50/30"
        >
          {shot ? "★" : "?"}
        </div>
      )}
      <div className="min-w-0">
        <p className="font-display text-lg leading-tight">{moment.title}</p>
        <Stars stars={shot?.stars ?? 0} className="mt-0.5 text-sm" />
        <p className="mt-1 text-xs text-dusk-100/70">{moment.hint}</p>
        <p className="mt-1.5 flex flex-wrap gap-1.5">
          {daily && (
            <span className={`${TAG} bg-dusk-400/80 text-dusk-900`}>
              {dailyDone ? "Today's photo ✓" : "Today's photo"}
            </span>
          )}
          {moment.on?.map((kind) => (
            <span key={kind} className={`${TAG} border border-dusk-50/25`}>
              {EVENINGS[kind].title}
            </span>
          ))}
          {!tonight && <span className={`${TAG} text-dusk-100/50`}>Not tonight</span>}
        </p>
      </div>
    </li>
  );
}

/** Every moment worth photographing, with the best shot of each found so far. */
export function PhotoList({ onOpenPhoto }: { onOpenPhoto: (id: string) => void }) {
  return (
    <div className="flex-1 space-y-6 overflow-y-auto pb-4">
      {SECTIONS.map((section) => (
        <section key={section.title} aria-label={section.title}>
          <h3 className="mb-2 text-xs uppercase tracking-widest text-dusk-100/60">
            {section.title}
          </h3>
          <ul className="grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
            {section.moments.map((moment) => (
              <MomentCard key={moment.id} moment={moment} onOpenPhoto={onOpenPhoto} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
