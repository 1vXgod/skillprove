import { listJobApplications, loadSharingSettings } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { applicantListSchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../../lib/http";
import { toApplicantSummary } from "../../../../../../../../lib/jobs/applicants";
import { requireDb, type RouteContext } from "../../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; jobId: string }>;

/**
 * A job's applicants, newest first, for owners, admins and recruiters only. Each shows only what the
 * candidate shared when applying, minus what they hid since; withdrawn ones show status and dates.
 */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId, jobId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  const records = await listJobApplications(db, user.id, scope.companyId, idFromUrl(jobId));
  const settings = await loadSharingSettings(db, records.map((r) => r.candidateUserId));
  return ok(applicantListSchema.parse({ items: records.map((r) => toApplicantSummary(r, settings.get(r.candidateUserId)!)) }));
});
