import { cancelAssessmentInvitation, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../../lib/http";
import { presentCompanyInvitations } from "../../../../../../../../lib/invitations";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; invitationId: string }>;

/**
 * Cancels a pending invitation. Final, with its date; no wait follows (it still counts toward the
 * 30 per day). INVITATION_FINAL once accepted or otherwise closed, INVITATION_EXPIRED past the
 * deadline. The candidate is notified; audited (IDs only).
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId, invitationId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const record = await cancelAssessmentInvitation(db, user.id, scope.companyId, idFromUrl(invitationId));
  const [item] = await presentCompanyInvitations(db, user.id, [record], contentLocale(request, user));
  return ok(item);
});
