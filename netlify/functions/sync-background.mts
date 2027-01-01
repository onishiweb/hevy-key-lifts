// Netlify Background Function (the "-background" suffix gives it 15 minutes and a
// 202 response straight away). Runs one user's Hevy sync: incremental when it
// can, otherwise (or when asked) the full, resumable sync.
import { runSync } from "../../app/sync/incremental.server";
import { verifySyncToken } from "../../app/sync/token.server";
import { invokeSyncFunction } from "../../app/sync/trigger.server";

/** Stop with margin before the 15 min hard limit, then hand off to a fresh invocation. */
const BUDGET_MS = 12 * 60_000;

export default async (req: Request) => {
  const token = verifySyncToken(await req.json().catch(() => null));
  if (!token) {
    console.warn("sync-background: rejected unsigned or expired request");
    return;
  }

  const outcome = await runSync(token.userId, token.mode, { deadline: Date.now() + BUDGET_MS });
  console.log(`sync-background: ${token.userId} (${token.mode}) → ${outcome}`);

  if (outcome === "continue") {
    // Resumes the full sync from next_page ("auto" picks full while it's mid-way).
    await invokeSyncFunction(new URL(req.url).origin, token.userId);
  }
};
