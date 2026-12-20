import { useEffect, useState } from "react";
import styles from "./HeroNumber.module.css";

// The roll-in plays on a full page load (first visit or refresh) only. This
// module stays loaded across client-side navigation, so once it has played,
// returning to the page shows the number straight away. A refresh reloads
// the module and the animation plays again.
let hasPlayed = false;

/**
 * A large figure whose digits roll up from 0 like an odometer. The final
 * value is in the server HTML (each column is already positioned on its
 * digit); the roll is a CSS animation from 0, so it starts on first paint
 * without waiting for JavaScript and never flashes the wrong number.
 */
export function HeroNumber({ value, unit }: { value: string; unit: string }) {
  // Decided once per mount: true on the server render and the hydrating client
  // render (so they match), false when mounted later by client navigation.
  // Re-renders never change it, so a roll in progress is never cut short.
  const [animate] = useState(() => !hasPlayed);
  useEffect(() => {
    hasPlayed = true;
  }, []);

  let digitIndex = 0;
  return (
    <span className={`${styles.hero} ${animate ? styles.animate : ""}`}>
      <span className={styles.visuallyHidden}>
        {value} {unit}
      </span>
      <span className={styles.figure} aria-hidden="true">
        {[...value].map((ch, i) => {
          if (!/\d/.test(ch)) {
            return (
              <span key={i} className={styles.sep}>
                {ch}
              </span>
            );
          }
          const order = digitIndex++;
          return (
            <span
              key={i}
              className={styles.column}
              style={{ "--digit": Number(ch), "--order": order } as React.CSSProperties}
            >
              <span className={styles.reel}>
                {"0123456789".split("").map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
              {/* Sizes the column to this digit's own width (proportional figures). */}
              <span className={styles.sizer}>{ch}</span>
            </span>
          );
        })}
      </span>
      <span className={styles.unit} aria-hidden="true">
        {unit}
      </span>
    </span>
  );
}
