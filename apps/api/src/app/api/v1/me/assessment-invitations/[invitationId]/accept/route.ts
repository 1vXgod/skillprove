import { acceptAssessmentInvitation, getCandidateInvitation } from "@skillprove/database";
import { acceptAssessmentInvitationSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ApiError, notFound, ok } from "../../../../../../../lib/http";
import { fingerprintConsent, presentMyInvitation, presentMyInvitations } from "../../../../../../../lib/invitations";
import { contentLocale, parseBody, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ invitationId: string }>;

/**
 * Accepts with the preview the candidate confirmed: `{ confirm: true, previewId }`. The consent
 * record stores exactly that preview, including the retake notice. PREVIEW_CHANGED if it changed
 * since; INVITATION_EXPIRED past the deadline; INVITATION_FINAL if no longer pending. The company is notified.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { invitationId } = await context.params;
  const { previewId } = await parseBody(request, acceptAssessmentInvitationSchema);
  const db = requireDb();
  const locale = contentLocale(request, user);
  const record = await getCandidateInvitation(db, user.id, idFromUrl(invitationId));
  if (!record) throw notFound();
  if (record.status === "EXPIRED") throw new ApiError("INVITATION_EXPIRED", "This invitation's deadline has passed.", 409);
  if (record.status !== "PENDING") throw new ApiError("INVITATION_FINAL", "This invitation can no longer change.", 409);
  const { consent } = await presentMyInvitation(db, record, locale);
  if (fingerprintConsent(consent) !== previewId) throw new ApiError("PREVIEW_CHANGED", "What the company would see has changed. Check the new preview.", 409);
  const accepted = await acceptAssessmentInvitation(db, user.id, record.id, { ...consent, consentedAt: new Date().toISOString() });
  const [item] = await presentMyInvitations(db, [accepted], locale);
  return ok(item);
});
