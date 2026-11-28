import { updateCompanyProfile } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { companyUpdateSchema } from "@skillprove/validation";
import { requireCompanyMembership, requireCompanyRole, withAuth } from "../../../../../lib/auth/guards";
import { toCompany } from "../../../../../lib/companies/present";
import { notFound, ok } from "../../../../../lib/http";
import { parseBody, requireDb, type RouteContext } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/** The company profile, for any active member. Others get the same 403 whatever the ID. */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  const company = await scope.getCompany();
  if (!company) throw notFound();
  return ok(toCompany(company));
});

/** Edits the profile (owners and admins). Needs `expectedUpdatedAt`; 409 if stale or the slug is taken. */
export const PUT = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.manageCompany);
  const input = await parseBody(request, companyUpdateSchema);
  return ok(toCompany(await updateCompanyProfile(requireDb(), user.id, scope.companyId, input)));
});
