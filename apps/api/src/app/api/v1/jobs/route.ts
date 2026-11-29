import { listJobFeed } from "@skillprove/database";
import { jobFeedQuerySchema, jobFeedSchema } from "@skillprove/validation";
import { withAuth } from "../../../../lib/auth/guards";
import { ok } from "../../../../lib/http";
import { toFeedItem } from "../../../../lib/jobs/present";
import { contentLocale, parseQuery, requireDb } from "../../../../lib/request";

export const dynamic = "force-dynamic";

/**
 * Open jobs ranked by the signed-in user's live fit-v1 (skills and logistics only), highest first.
 * `?cursor=` is the position in the ranking, from the previous page's `nextCursor`.
 */
export const GET = withAuth(async (request, user) => {
  const { cursor, limit } = parseQuery(request, jobFeedQuerySchema);
  const locale = contentLocale(request, user);
  const feed = await listJobFeed(requireDb(), user.id, { offset: cursor ?? 0, limit });
  return ok(jobFeedSchema.parse({ items: feed.items.map((entry) => toFeedItem(entry, locale)), nextCursor: feed.nextOffset === null ? null : String(feed.nextOffset) }));
});
