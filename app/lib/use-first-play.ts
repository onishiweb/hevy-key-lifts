import { useEffect, useState } from "react";

// This module stays loaded across client-side navigation and reloads on a
// refresh, so intro animations play once per full page load.
const played = new Set<string>();

/**
 * Should this mount play the `id` intro animation? True on the server render
 * and the hydrating client render (so they match), and for everything mounted
 * together with the first one; false once it has played. Never changes after
 * mount, so an animation in progress is never cut short.
 */
export function useFirstPlay(id: string): boolean {
  const [first] = useState(() => !played.has(id));
  useEffect(() => {
    played.add(id);
  }, [id]);
  return first;
}
