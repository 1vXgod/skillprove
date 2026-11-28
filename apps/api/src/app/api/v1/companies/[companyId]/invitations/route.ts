import { createInvitation } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { invitationCreatedSchema, invitationCreateSchema, invitationListSchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { toInvitation } from "../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../lib/http";
import { parseBody, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/** Pending invitations (owners and admins). Tokens are never returned here. */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  return ok(invitationListSchema.parse({ items: (await scope.listPendingInvitations()).map(toInvitation) }));
});

/**
 * Invites an email (owners and admins; only an OWNER invites an OWNER). 201 with the token, which
 * appears only in this response: no email is sent yet, so the inviter copies the link. 409 when the
 * email is already invited or a member, 429 past the pending cap.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  const input = await parseBody(request, invitationCreateSchema);
  const { invitation, token } = await createInvitation(requireDb(), user.id, scope.companyId, input);
  return ok(invitationCreatedSchema.parse({ invitation: toInvitation(invitation), token }), 201);
});
