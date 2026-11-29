import { publishJobPost } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../../lib/http";
import { toJobPost } from "../../../../../../../../lib/jobs/present";
import { contentLocale, requireDb, type RouteContext } from "../../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; jobId: string }>;

/**
 * Publishes a draft (owners and admins), audited. 403 COMPANY_UNVERIFIED until the company is
 * verified; 409 JOB_REQUIRED_SKILL without a required skill, JOB_LOCATION_REQUIRED without remote
 * or a city, JOB_CLOSED once closed, and CONFLICT if it is no longer a draft.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId, jobId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.publishJobs);
  if (!(await scope.getJobPost(idFromUrl(jobId)))) throw notFound();
  return ok(toJobPost(await publishJobPost(requireDb(), user.id, jobId), contentLocale(request, user)));
});
