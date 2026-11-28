import { removeCompanyMember, updateCompanyMember } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { memberUpdateSchema } from "@skillprove/validation";
import { z } from "zod";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { toMember } from "../../../../../../../lib/companies/members";
import { notFound, ok } from "../../../../../../../lib/http";
import { parseBody, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; memberId: string }>;

/** A member ID from the URL is untrusted: anything that is not a UUID is simply not found. */
function memberIdOf(value: string) {
  if (!z.uuid().safeParse(value).success) throw notFound();
  return value;
}

/**
 * Changes a member's role or suspends or reactivates them (owners and admins). 403 for one's own
 * membership and, unless the caller is an OWNER, for anything involving an OWNER; 409 LAST_OWNER
 * if no active owner would remain.
 */
export const PUT = withAuth(async (request, user, context: Context) => {
  const { companyId, memberId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  const change = await parseBody(request, memberUpdateSchema);
  return ok(toMember(await updateCompanyMember(requireDb(), user.id, scope.companyId, memberIdOf(memberId), change), user.id));
});

/** Removes a member (status REMOVED; the row is kept). The same rules as PUT apply. */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { companyId, memberId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  await removeCompanyMember(requireDb(), user.id, scope.companyId, memberIdOf(memberId));
  return ok({ removed: true });
});
