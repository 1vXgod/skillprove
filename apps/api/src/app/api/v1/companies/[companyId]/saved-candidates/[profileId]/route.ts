import { saveDiscoveredCandidate, unsaveDiscoveredCandidate } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; profileId: string }>;

/**
 * Saves a discoverable candidate, privately: the candidate is never told, and no candidate-facing
 * endpoint shows it. Saving twice is harmless. 404 when this company may not discover them. Audited (IDs only).
 */
export const PUT = withAuth(async (_request, user, context: Context) => {
  const { companyId, profileId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  await saveDiscoveredCandidate(requireDb(), user.id, scope.companyId, idFromUrl(profileId));
  return ok({ saved: true });
});

/** Removes a saved candidate. Harmless when not saved. Audited (IDs only). */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { companyId, profileId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  await unsaveDiscoveredCandidate(requireDb(), user.id, scope.companyId, idFromUrl(profileId));
  return ok({ saved: false });
});
