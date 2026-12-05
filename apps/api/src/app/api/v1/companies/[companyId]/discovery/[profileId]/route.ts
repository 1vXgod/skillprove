import { getDiscoveredCandidate, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { candidateViewSchema, discoveredCandidateDetailSchema, discoveryJobQuerySchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { limitDiscoveryReads, toCompanyFit } from "../../../../../../../lib/discovery/present";
import { notFound, ok } from "../../../../../../../lib/http";
import { contentLocale, parseQuery, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; profileId: string }>;

/**
 * One discoverable candidate, as `getCandidateView` shows verified companies, with the live fit for
 * `jobId` if given. 404 when this company may not discover them, the same as for an unknown profile.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId, profileId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const { jobId } = parseQuery(request, discoveryJobQuerySchema);
  await limitDiscoveryReads(db, scope.companyId);
  const locale = contentLocale(request, user);
  const found = await getDiscoveredCandidate(db, user.id, scope.companyId, idFromUrl(profileId), jobId, locale);
  if (!found) throw notFound();
  return ok(discoveredCandidateDetailSchema.parse({ candidate: candidateViewSchema.parse(found.view), saved: found.saved, fit: toCompanyFit(found.fit, found.job, locale) }));
});
