import { useEffect, useState } from "react";
import { useFetcher } from "react-router";

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Hidden form field carrying the browser's time zone (filled in after load; the server can't know it). */
export function BrowserTimeZoneInput() {
  const [zone, setZone] = useState("");
  useEffect(() => setZone(browserZone()), []);
  return <input type="hidden" name="timeZone" value={zone} />;
}

/**
 * While the user has no time zone stored, save the browser's once. Loaders
 * re-run after the save, so the page's dates switch to the user's calendar.
 */
export function TimeZoneDetector({ needed }: { needed: boolean }) {
  const fetcher = useFetcher();
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!needed || sent) return;
    setSent(true);
    fetcher.submit({ timeZone: browserZone() }, { method: "post", action: "/timezone" });
  }, [needed, sent, fetcher]);
  return null;
}
