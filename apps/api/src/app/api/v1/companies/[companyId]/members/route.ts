import { companyMemberListSchema } from "@skillprove/validation";
import { requireCompanyMembership, withAuth } from "../../../../../../lib/auth/guards";
import { toMember } from "../../../../../../lib/companies/members";
import { ok } from "../../../../../../lib/http";
import type { RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/** The team (active and suspended members, with their email), for any active member. */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  const members = await scope.listTeam();
  return ok(companyMemberListSchema.parse({ items: members.map((member) => toMember(member, user.id)) }));
});
