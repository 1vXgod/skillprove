import { declineAssessmentInvitation } from "@skillprove/database";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { presentMyInvitations } from "../../../../../../../lib/invitations";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ invitationId: string }>;

/** Declines a pending invitation. Final; the company may invite again after 30 days, and is notified. */
export const POST = withAuth(async (request, user, context: Context) => {
  const { invitationId } = await context.params;
  const db = requireDb();
  const declined = await declineAssessmentInvitation(db, user.id, idFromUrl(invitationId));
  const [item] = await presentMyInvitations(db, [declined], contentLocale(request, user));
  return ok(item);
});
