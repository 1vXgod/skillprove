import { saveJob, unsaveJob } from "@skillprove/database";
import { withAuth } from "../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ jobId: string }>;

/** Saves an open job for later, private to the user. Saving twice is harmless; 404 if it is not open. */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { jobId } = await context.params;
  await saveJob(requireDb(), user.id, idFromUrl(jobId));
  return ok({ saved: true });
});

/** Removes a saved job. Removing one that is not saved is harmless. */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { jobId } = await context.params;
  await unsaveJob(requireDb(), user.id, idFromUrl(jobId));
  return ok({ saved: false });
});
