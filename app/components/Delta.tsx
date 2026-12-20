import { formatDelta, type Unit } from "~/lib/format";
import styles from "./Delta.module.css";

/**
 * A signed change in a result. Coloured by whether the direction is good
 * (status colours are for outputs like this, never general UI); the sign is
 * always in the text, so colour is never the only cue. Changes that round to
 * zero, and metrics where more isn't better, stay neutral.
 */
export function Delta({
  kg,
  unit,
  upIsGood = true,
  className,
}: {
  kg: number;
  unit: Unit;
  /** false for metrics where direction isn't good or bad (volume, sessions…). */
  upIsGood?: boolean | null;
  className?: string;
}) {
  const text = formatDelta(kg, unit);
  const zero = text.startsWith("±");
  const tone = zero || upIsGood === null ? "neutral" : (kg > 0) === upIsGood ? "good" : "bad";
  return <span className={[styles[tone], className].filter(Boolean).join(" ")}>{text}</span>;
}
