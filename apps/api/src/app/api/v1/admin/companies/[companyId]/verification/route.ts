import { reviewVerificationRequest } from "@skillprove/database";
import { verificationReviewSchema } from "@skillprove/validation";
import { requirePlatformAdmin, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { parseBody, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * Decides a company's pending verification request: VERIFIED or REJECTED with an optional note
 * for the owners (platform administrators only; audited). 404 when nothing is pending.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  await requirePlatformAdmin(user);
  const { companyId } = await context.params;
  const { decision, note } = await parseBody(request, verificationReviewSchema);
  const reviewed = await reviewVerificationRequest(requireDb(), { type: "PLATFORM_ADMIN", userId: user.id }, idFromUrl(companyId), decision, note);
  return ok({ id: reviewed.id, status: reviewed.status, reviewedAt: reviewed.reviewedAt?.toISOString() ?? null });
});
