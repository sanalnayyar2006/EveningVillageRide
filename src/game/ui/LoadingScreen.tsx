"use client";

import { useProgress } from "@react-three/drei";
import { AnimatePresence, motion } from "framer-motion";

export function LoadingScreen({ visible }: { visible: boolean }) {
  // Counts files loaded through three's loaders (models, textures). With none listed in the
  // asset manifest the total stays 0 and the bar shimmers instead.
  const { progress, total } = useProgress();

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="loading"
          className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-dusk-900"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 1.2, ease: "easeOut" } }}
        >
          <p className="font-display text-3xl text-dusk-100">Evening Village Ride</p>
          {total > 0 ? (
            <span
              className="mt-6 block h-px w-40 overflow-hidden bg-dusk-400/30"
              role="progressbar"
              aria-label="Loading"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress)}
            >
              <motion.span
                className="block h-full origin-left bg-dusk-400"
                animate={{ scaleX: progress / 100 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
              />
            </span>
          ) : (
            <motion.span
              className="mt-6 h-px w-40 origin-left bg-dusk-400"
              animate={{ scaleX: [0, 1, 0], originX: [0, 0, 1] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
