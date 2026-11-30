import { loadSharingSettings, openJobApplication } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { requireCompanyRole, withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../../lib/http";
import { toApplicantDetail } from "../../../../../../../lib/jobs/applicants";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string; applicationId: string }>;

/**
 * One application, for owners, admins and recruiters only: what the candidate shared when applying
 * (minus what they hid since) and the fit snapshot. The first time it is opened it becomes VIEWED
 * (audited; the candidate is not told).
 */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId, applicationId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  const record = await openJobApplication(db, user.id, scope.companyId, idFromUrl(applicationId));
  const settings = await loadSharingSettings(db, [record.candidateUserId]);
  return ok(toApplicantDetail(record, settings.get(record.candidateUserId)!));
});
