// Netlify Background Function (the "-background" suffix gives it 15 minutes and a
// 202 response straight away). Runs the initial Hevy sync for one user.
import { runInitialSync } from "../../app/sync/initial.server";
import { verifySyncToken } from "../../app/sync/token.server";
import { invokeSyncFunction } from "../../app/sync/trigger.server";

/** Stop with margin before the 15 min hard limit, then hand off to a fresh invocation. */
const BUDGET_MS = 12 * 60_000;

export default async (req: Request) => {
  const userId = verifySyncToken(await req.json().catch(() => null));
  if (!userId) {
    console.warn("sync-initial-background: rejected unsigned or expired request");
    return;
  }

  const outcome = await runInitialSync(userId, { deadline: Date.now() + BUDGET_MS });
  console.log(`sync-initial-background: ${userId} → ${outcome}`);

  if (outcome === "continue") {
    await invokeSyncFunction(new URL(req.url).origin, userId);
  }
};
