import { startInvitedAttempt } from "@skillprove/database";
import { invitedAttemptSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ invitationId: string }>;

/**
 * Starts the invitation's one attempt, or returns it while in progress, so the usual take flow
 * continues with `attemptId`. INVITATION_NOT_ACCEPTED before accepting, INVITATION_EXPIRED past
 * the deadline, INVITATION_FINAL once used or closed.
 */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { invitationId } = await context.params;
  const started = await startInvitedAttempt(requireDb(), user.id, idFromUrl(invitationId));
  return ok(invitedAttemptSchema.parse(started), started.created ? 201 : 200);
});
