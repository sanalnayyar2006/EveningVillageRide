"use client";

import { motion } from "framer-motion";

interface StarsProps {
  stars: number;
  /** Pop the earned stars in one after another, for the moment a photo is judged. */
  animate?: boolean;
  className?: string;
}

/** A row of three stars, the earned ones filled. */
export function Stars({ stars, animate = false, className = "" }: StarsProps) {
  return (
    <span
      role="img"
      aria-label={`${stars} of 3 stars`}
      className={`inline-flex gap-0.5 leading-none ${className}`}
    >
      {[0, 1, 2].map((i) => {
        const earned = i < stars;
        return (
          <motion.span
            key={i}
            aria-hidden
            className={earned ? "text-dusk-200" : "text-dusk-50/30"}
            initial={animate && earned ? { scale: 0, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.5 + i * 0.25, type: "spring", stiffness: 420, damping: 18 }}
          >
            {earned ? "★" : "☆"}
          </motion.span>
        );
      })}
    </span>
  );
}
