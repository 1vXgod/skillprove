import { getCandidateInvitation } from "@skillprove/database";
import { withAuth } from "../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../lib/http";
import { presentMyInvitation } from "../../../../../../lib/invitations";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ invitationId: string }>;

/**
 * One of the candidate's invitations. While pending, `preview` lists exactly what the company will
 * see once the attempt is scored, and the retake notice, with the `previewId` accepting sends back.
 * Another person's invitation is 404.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { invitationId } = await context.params;
  const db = requireDb();
  const record = await getCandidateInvitation(db, user.id, idFromUrl(invitationId));
  if (!record) throw notFound();
  return ok((await presentMyInvitation(db, record, contentLocale(request, user))).detail);
});
