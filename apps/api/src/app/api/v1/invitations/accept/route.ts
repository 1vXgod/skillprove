import { acceptInvitation } from "@skillprove/database";
import { invitationAcceptedSchema, invitationAcceptSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { parseBody, requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/**
 * Accepts an invitation from its link (signed in; the token goes in the body, never the URL the
 * API logs). The signed-in user's verified email must match: 403 INVITATION_EMAIL_MISMATCH, or
 * EMAIL_UNVERIFIED without one. 404 INVITATION_INVALID for unknown, expired, revoked or used
 * invitations, 409 ALREADY_MEMBER for a current member.
 */
export const POST = withAuth(async (request, user) => {
  const { token } = await parseBody(request, invitationAcceptSchema);
  return ok(invitationAcceptedSchema.parse(await acceptInvitation(requireDb(), user.id, { token })));
});
