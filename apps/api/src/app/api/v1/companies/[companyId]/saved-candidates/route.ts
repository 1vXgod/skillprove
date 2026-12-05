import { listSavedDiscoveredCandidates, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { discoveryJobQuerySchema, savedCandidateListSchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { limitDiscoveryReads, toDiscoveredCandidate } from "../../../../../../lib/discovery/present";
import { ok } from "../../../../../../lib/http";
import { contentLocale, parseQuery, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * The company's saved candidates, newest saved first, private to the company. Only those still
 * discoverable are listed; with `jobId`, each has its live fit. Counts toward the discovery read limit.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const { jobId } = parseQuery(request, discoveryJobQuerySchema);
  await limitDiscoveryReads(db, scope.companyId);
  const locale = contentLocale(request, user);
  const result = await listSavedDiscoveredCandidates(db, user.id, scope.companyId, jobId, locale);
  return ok(savedCandidateListSchema.parse({ items: result.items.map((item) => ({ ...toDiscoveredCandidate(item, result.job, locale), savedAt: item.savedAt!.toISOString() })) }));
});
