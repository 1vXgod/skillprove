import { getJobForCandidate } from "@skillprove/database";
import { withAuth } from "../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../lib/http";
import { toJobDetail } from "../../../../../lib/jobs/present";
import { contentLocale, requireDb, type RouteContext } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ jobId: string }>;

/**
 * An open job with the signed-in user's fit explained and what would raise it, each linked to an
 * assessment they can take now when one exists. Drafts, paused and closed jobs are not found.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { jobId } = await context.params;
  const detail = await getJobForCandidate(requireDb(), user.id, idFromUrl(jobId));
  if (!detail) throw notFound();
  return ok(toJobDetail(detail, contentLocale(request, user)));
});
