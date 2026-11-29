import { countFollowers } from "@skillprove/database";
import { followerCountSchema } from "@skillprove/validation";
import { requireCompanyMembership, withAuth } from "../../../../../../lib/auth/guards";
import { ok } from "../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/** How many users follow the company, for its members. Never who: no endpoint returns followers. */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  return ok(followerCountSchema.parse({ count: await countFollowers(requireDb(), scope.companyId) }));
});
