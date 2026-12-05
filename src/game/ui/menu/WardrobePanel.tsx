"use client";

import type { ReactNode } from "react";
import { canFilterPhotos } from "@/game/photography/capture";
import {
  BIKES,
  describeNeeds,
  FILTERS,
  isUnlocked,
  OUTFITS,
  type Earned,
} from "@/game/unlocks/unlocks";
import { totalStars, useJournalStore } from "@/store/journalStore";
import { useWardrobeStore } from "@/store/wardrobeStore";
import { MenuButton } from "./MenuButton";

/** The sky at golden hour, to show what a filter does to it. */
const SAMPLE_SKY = "linear-gradient(160deg, #6f7fb8 0%, #f2a65a 55%, #c4553a 80%, #3b2a2a 100%)";

interface Choice<Id extends string> {
  id: Id;
  name: string;
  description: string;
  needs?: Partial<Earned>;
  swatch: ReactNode;
}

function Swatch({ colours }: { colours: string[] }) {
  return (
    <span className="flex shrink-0 -space-x-1.5" aria-hidden>
      {colours.map((colour) => (
        <span
          key={colour}
          className="size-5 rounded-full border border-dusk-900/60"
          style={{ background: colour }}
        />
      ))}
    </span>
  );
}

function Section<Id extends string>({
  title,
  choices,
  selected,
  earned,
  onSelect,
}: {
  title: string;
  choices: Choice<Id>[];
  selected: Id;
  earned: Earned;
  onSelect: (id: Id) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-xs uppercase tracking-widest text-dusk-100/60">{title}</legend>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {choices.map((choice) => {
          const open = isUnlocked(choice, earned);
          const active = choice.id === selected;
          return (
            <button
              key={choice.id}
              type="button"
              disabled={!open}
              aria-pressed={active}
              onClick={() => onSelect(choice.id)}
              className={`flex flex-col gap-1.5 rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-dusk-200 ${
                active
                  ? "border-dusk-400 bg-dusk-600/60"
                  : open
                    ? "border-dusk-50/25 hover:bg-dusk-50/10"
                    : "cursor-default border-dashed border-dusk-50/15 text-dusk-50/45"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm leading-tight">{choice.name}</span>
                {choice.swatch}
              </span>
              <span className="text-xs leading-snug text-dusk-100/65">
                {open ? choice.description : `Earn ${describeNeeds(choice)} to unlock`}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Pick a bike, the rider's clothes and a camera filter from what the photo list has earned. */
export function WardrobePanel({ onBack }: { onBack: () => void }) {
  const stars = useJournalStore(totalStars);
  const dailies = useJournalStore((s) => s.dailyDone.length);
  const earned = { stars, dailies };
  const wardrobe = useWardrobeStore();

  return (
    <div className="w-full max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-3xl">Bike &amp; camera</h2>
        <p className="mt-1 text-sm text-dusk-100/70 tabular-nums">
          {stars === 1 ? "1 star" : `${stars} stars`} ·{" "}
          {dailies === 1 ? "1 daily photo" : `${dailies} daily photos`}. Earn more from the photo
          list.
        </p>
      </div>

      <Section
        title="Bicycle"
        selected={wardrobe.bike}
        earned={earned}
        onSelect={wardrobe.setBike}
        choices={BIKES.map((bike) => ({ ...bike, swatch: <Swatch colours={[bike.frame]} /> }))}
      />
      <Section
        title="Rider"
        selected={wardrobe.outfit}
        earned={earned}
        onSelect={wardrobe.setOutfit}
        choices={OUTFITS.map((outfit) => ({
          ...outfit,
          swatch: <Swatch colours={[outfit.kurta, outfit.scarf]} />,
        }))}
      />
      {canFilterPhotos && (
        <Section
          title="Camera filter"
          selected={wardrobe.filter}
          earned={earned}
          onSelect={wardrobe.setFilter}
          choices={FILTERS.map((filter) => ({
            ...filter,
            swatch: (
              <span
                aria-hidden
                className="h-5 w-8 shrink-0 rounded-sm border border-dusk-900/60"
                style={{ background: SAMPLE_SKY, filter: filter.css }}
              />
            ),
          }))}
        />
      )}

      <div className="max-w-xs">
        <MenuButton onClick={onBack}>Back</MenuButton>
      </div>
    </div>
  );
}
