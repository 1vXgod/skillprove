import { countApplicantsByJob, createJobPost } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { jobPostInputSchema, jobPostListSchema, jobStatusFilterSchema } from "@skillprove/validation";
import { z } from "zod";
import { requireCompanyMembership, requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { ok } from "../../../../../../lib/http";
import { toJobPost } from "../../../../../../lib/jobs/present";
import { contentLocale, parseBody, parseQuery, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

const listQuery = z.object({ status: jobStatusFilterSchema.optional() });

/**
 * The company's jobs, drafts and paused ones included, for any active member, each with its
 * applicant counts (not withdrawn, and not yet opened). `?status=` filters.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  const { status } = parseQuery(request, listQuery);
  const locale = contentLocale(request, user);
  const jobs = await scope.listJobPosts(status);
  const counts = await countApplicantsByJob(requireDb(), scope.companyId, jobs.map((job) => job.id));
  return ok(jobPostListSchema.parse({ items: jobs.map((job) => ({ ...toJobPost(job, locale), applicants: counts.get(job.id) ?? { total: 0, new: 0 } })) }));
});

/** A new draft (owners, admins and recruiters). Publishing is a separate step for owners and admins. */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.authorJobs);
  const input = await parseBody(request, jobPostInputSchema);
  return ok(toJobPost(await createJobPost(requireDb(), user.id, scope.companyId, input), contentLocale(request, user)), 201);
});
