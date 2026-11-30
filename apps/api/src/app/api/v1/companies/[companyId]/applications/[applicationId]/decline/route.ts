import { loadSharingSettings, setJobApplicationStatus } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../../lib/http";
import { toApplicantDetail } from "../../../../../../../../lib/jobs/applicants";
import { requireDb, type RouteContext } from "../../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; applicationId: string }>;

/** Declines the application, which is final. Audited; the candidate is notified. Owners, admins and recruiters only; APPLICATION_FINAL once declined or withdrawn. */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { companyId, applicationId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  const record = await setJobApplicationStatus(db, user.id, scope.companyId, idFromUrl(applicationId), "DECLINED");
  const settings = await loadSharingSettings(db, [record.candidateUserId]);
  return ok(toApplicantDetail(record, settings.get(record.candidateUserId)!));
});
