import { withdrawJobApplication } from "@skillprove/database";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { toMyApplication } from "../../../../../../../lib/jobs/apply";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ applicationId: string }>;

/** Withdraws the user's own application. Final: APPLICATION_FINAL if it was already declined or withdrawn. */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { applicationId } = await context.params;
  return ok(toMyApplication(await withdrawJobApplication(requireDb(), user.id, idFromUrl(applicationId))));
});
