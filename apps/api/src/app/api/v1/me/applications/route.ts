import { listMyJobApplications } from "@skillprove/database";
import { myApplicationListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { toMyApplication } from "../../../../../lib/jobs/apply";
import { requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The signed-in user's applications, newest first, whatever the job's status now. */
export const GET = withAuth(async (_request, user) => {
  const items = await listMyJobApplications(requireDb(), user.id);
  return ok(myApplicationListSchema.parse({ items: items.map(toMyApplication) }));
});
