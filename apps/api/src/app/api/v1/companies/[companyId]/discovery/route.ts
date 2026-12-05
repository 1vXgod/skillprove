import { discoverCandidates, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { discoveryListSchema, discoveryQuerySchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { limitDiscoveryReads, toDiscoveredCandidate } from "../../../../../../lib/discovery/present";
import { ok } from "../../../../../../lib/http";
import { contentLocale, parseQuery, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * Discoverable candidates (Milestone 12), for owners, admins and recruiters of a verified company.
 * Each is shown exactly as `getCandidateView` shows verified companies; with `jobId` (one of the
 * company's own jobs that is not closed) they are ranked by live fit from that view alone. Filters
 * read only what the candidate shows. The candidate is never told they were viewed.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const { page, pageSize, ...filters } = parseQuery(request, discoveryQuerySchema);
  await limitDiscoveryReads(db, scope.companyId);
  const locale = contentLocale(request, user);
  const result = await discoverCandidates(db, user.id, scope.companyId, filters, { page, pageSize }, locale);
  return ok(
    discoveryListSchema.parse({
      items: result.items.map((item) => toDiscoveredCandidate(item, result.job, locale)),
      page,
      pageSize,
      total: result.total,
      truncated: result.truncated,
    }),
  );
});
