import { listMyInvitations } from "@skillprove/database";
import { myInvitationListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { toMyInvitation } from "../../../../../lib/companies/invitations";
import { ok } from "../../../../../lib/http";
import { requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** Pending invitations addressed to the signed-in user's verified email, with the company name. */
export const GET = withAuth(async (_request, user) => {
  return ok(myInvitationListSchema.parse({ items: (await listMyInvitations(requireDb(), user.id)).map(toMyInvitation) }));
});
