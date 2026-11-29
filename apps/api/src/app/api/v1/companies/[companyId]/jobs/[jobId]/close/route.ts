import { closeJobPost } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../../lib/http";
import { toJobPost } from "../../../../../../../../lib/jobs/present";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; jobId: string }>;

/** Closes a job (owners and admins), audited. Final: 409 JOB_CLOSED if it already is. */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId, jobId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.publishJobs);
  if (!(await scope.getJobPost(idFromUrl(jobId)))) throw notFound();
  return ok(toJobPost(await closeJobPost(requireDb(), user.id, jobId), contentLocale(request, user)));
});
