import { acceptInvitation } from "@skillprove/database";
import { invitationAcceptedSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ invitationId: string }>;

/** Accepts an invitation from the in-app list, by ID. The same email and validity rules apply. */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { invitationId } = await context.params;
  return ok(invitationAcceptedSchema.parse(await acceptInvitation(requireDb(), user.id, { invitationId: idFromUrl(invitationId) })));
});
