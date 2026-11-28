import { revokeInvitation } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; invitationId: string }>;

/** Revokes a pending invitation (owners and admins; only an OWNER revokes an OWNER invitation). */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { companyId, invitationId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  await revokeInvitation(requireDb(), user.id, scope.companyId, idFromUrl(invitationId));
  return ok({ revoked: true });
});
