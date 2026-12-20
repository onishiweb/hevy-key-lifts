import { LOGO_ACCENT, LOGO_PATHS, LOGO_VIEWBOX } from "./logo-paths";

/**
 * The Key Lifts mark, inline so it follows the theme: the barbell uses the
 * current text colour (dark on light, light on dark) and the accent stays
 * brand purple. Regenerate the paths with `npm run icons`.
 */
export function Logo({
  height = 24,
  title,
  className,
}: {
  height?: number;
  /** Accessible name; omit when the logo sits next to visible text (decorative). */
  title?: string;
  className?: string;
}) {
  const [, , w, h] = LOGO_VIEWBOX.split(" ").map(Number);
  return (
    <svg
      viewBox={LOGO_VIEWBOX}
      height={height}
      width={Math.round((height * w!) / h!)}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {LOGO_PATHS.map((p, i) => (
        <path key={i} d={p.d} fill={p.tone === "fg" ? "currentColor" : LOGO_ACCENT} />
      ))}
    </svg>
  );
}
