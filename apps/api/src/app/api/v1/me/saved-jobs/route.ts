import { listSavedJobs, withFit } from "@skillprove/database";
import { savedJobListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { toFeedItem } from "../../../../../lib/jobs/present";
import { contentLocale, requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The user's saved jobs that are still open, newest saved first, each with its live fit. */
export const GET = withAuth(async (request, user) => {
  const db = requireDb();
  const locale = contentLocale(request, user);
  const entries = await withFit(db, user.id, await listSavedJobs(db, user.id));
  return ok(savedJobListSchema.parse({ items: entries.map((entry) => toFeedItem(entry, locale)) }));
});
