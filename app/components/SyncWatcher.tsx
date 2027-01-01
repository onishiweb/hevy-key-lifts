import { useEffect } from "react";
import { useFetcher, useLocation, useRevalidator } from "react-router";

const POLL_MS = 3000;

/**
 * While a sync runs, poll the (small) /sync loader rather than the whole page;
 * when it finishes, reload the page's data once so new workouts show up.
 * The /sync page polls by itself, so this stays off there.
 */
export function SyncWatcher({ syncing }: { syncing: boolean }) {
  const fetcher = useFetcher<{ status: string }>();
  const revalidator = useRevalidator();
  const onSyncPage = useLocation().pathname === "/sync";
  const active = syncing && !onSyncPage;

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (fetcher.state === "idle" && document.visibilityState === "visible") fetcher.load("/sync");
    }, POLL_MS);
    return () => clearInterval(id);
  }, [active, fetcher]);

  const status = fetcher.data?.status;
  const finished = active && status !== undefined && status !== "queued" && status !== "running";
  useEffect(() => {
    if (finished && revalidator.state === "idle") revalidator.revalidate();
  }, [finished, revalidator]);

  return null;
}
