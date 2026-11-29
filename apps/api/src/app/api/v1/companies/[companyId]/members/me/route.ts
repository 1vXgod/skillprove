import { leaveCompany } from "@skillprove/database";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * The signed-in user leaves the company (any role, active or suspended). 404 without a membership;
 * 409 LAST_OWNER for the last active owner, who must make someone else owner first. Rejoining
 * needs a new invitation. A static segment, so it wins over /members/:memberId.
 */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  await leaveCompany(requireDb(), user.id, idFromUrl(companyId));
  return ok({ left: true });
});
