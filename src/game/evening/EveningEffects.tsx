"use client";

import { useEveningStore } from "@/store/eveningStore";
import { Diyas } from "./Diyas";
import { Fireworks } from "./Fireworks";
import { HoliColours } from "./HoliColours";
import { Rain } from "./Rain";
import { Rainbow } from "./Rainbow";

/** What makes tonight different: rain and a rainbow, diyas and rockets, or Holi colours. */
export function EveningEffects() {
  const kind = useEveningStore((s) => s.kind);
  switch (kind) {
    case "drizzle":
      return (
        <>
          <Rain />
          <Rainbow />
        </>
      );
    case "diwali":
      return (
        <>
          <Diyas />
          <Fireworks />
        </>
      );
    case "holi":
      return <HoliColours />;
    case "clear":
    case "fog":
      // Fog is all light and haze (see Lighting); a clear evening needs nothing extra.
      return null;
  }
}
