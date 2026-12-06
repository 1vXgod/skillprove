import { auditInvitationResultRead, getCompanyInvitation, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../lib/http";
import { presentCompanyInvitationDetail } from "../../../../../../../lib/invitations";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; invitationId: string }>;

/**
 * One of the company's invitations. Once completed, `result` holds the frozen values (overall
 * score, pass or fail, a level and medal per skill), only the parts the candidate's consent record
 * showed, and never answers or attempt details. Before that, `result` is null. Reading a result is
 * audited, IDs only, at most once per person, invitation and day. 404 for another company's.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId, invitationId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const record = await getCompanyInvitation(db, user.id, scope.companyId, idFromUrl(invitationId));
  if (!record) throw notFound();
  const detail = await presentCompanyInvitationDetail(db, user.id, record, contentLocale(request, user));
  if (detail.result) await auditInvitationResultRead(db, user.id, scope.companyId, record.id);
  return ok(detail);
});
