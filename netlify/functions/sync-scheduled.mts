// Netlify Scheduled Function: every 6 hours, bring everyone's data up to date
// even if they haven't opened the app (and retry syncs that failed on a
// temporary Hevy error). Each user's sync runs in its own background function.
import { enqueueSync, usersDueForScheduledSync } from "../../app/sync/trigger.server";

const OLDER_THAN_MS = 6 * 60 * 60_000;

export default async (req: Request) => {
  // URL is the production site, even in local dev: a local run must start
  // local syncs, never production ones.
  const here = new URL(req.url);
  const origin = ["localhost", "127.0.0.1"].includes(here.hostname) ? here.origin : process.env.URL;
  if (!origin) throw new Error("sync-scheduled: URL is not set");
  const due = await usersDueForScheduledSync(OLDER_THAN_MS);
  let started = 0;
  for (const userId of due) if (await enqueueSync(userId, origin)) started++;
  console.log(`sync-scheduled: ${started} of ${due.length} due users started`);
};

export const config = { schedule: "0 */6 * * *" };
