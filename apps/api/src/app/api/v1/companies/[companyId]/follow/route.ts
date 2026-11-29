import { followCompany, unfollowCompany } from "@skillprove/database";
import { withAuth } from "../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * Follows a company, for any signed-in user (no membership needed). The company only ever sees how
 * many follow it, never who. Following twice is harmless; 404 for an unknown company.
 */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  await followCompany(requireDb(), user.id, idFromUrl(companyId));
  return ok({ following: true });
});

/** Stops following. Harmless when not following. */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  await unfollowCompany(requireDb(), user.id, idFromUrl(companyId));
  return ok({ following: false });
});
