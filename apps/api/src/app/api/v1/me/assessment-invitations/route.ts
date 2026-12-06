import { listCandidateInvitations } from "@skillprove/database";
import { myAssessmentInvitationListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { presentMyInvitations } from "../../../../../lib/invitations";
import { contentLocale, requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The signed-in candidate's assessment invitations: open ones first, then past ones. Overdue ones expire first. */
export const GET = withAuth(async (request, user) => {
  const db = requireDb();
  const records = await listCandidateInvitations(db, user.id);
  return ok(myAssessmentInvitationListSchema.parse({ items: await presentMyInvitations(db, records, contentLocale(request, user)) }));
});
