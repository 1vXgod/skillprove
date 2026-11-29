import { updateJobPost } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { jobPostUpdateSchema } from "@skillprove/validation";
import { requireCompanyMembership, requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../lib/http";
import { toJobPost } from "../../../../../../../lib/jobs/present";
import { contentLocale, parseBody, requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; jobId: string }>;

/** One of the company's jobs, for any active member. Another company's job is not found. */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId, jobId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  const job = await scope.getJobPost(idFromUrl(jobId));
  if (!job) throw notFound();
  return ok(toJobPost(job, contentLocale(request, user)));
});

/**
 * Edits a draft, open or paused job (owners, admins and recruiters). Needs `expectedUpdatedAt`:
 * 409 CONFLICT if someone saved first, JOB_CLOSED once closed; a published job must keep a
 * required skill (JOB_REQUIRED_SKILL) and remote or a city (JOB_LOCATION_REQUIRED).
 */
export const PUT = withAuth(async (request, user, context: Context) => {
  const { companyId, jobId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.authorJobs);
  if (!(await scope.getJobPost(idFromUrl(jobId)))) throw notFound();
  const { expectedUpdatedAt, ...data } = await parseBody(request, jobPostUpdateSchema);
  return ok(toJobPost(await updateJobPost(requireDb(), user.id, jobId, data, new Date(expectedUpdatedAt)), contentLocale(request, user)));
});
