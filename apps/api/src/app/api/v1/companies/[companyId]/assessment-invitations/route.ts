import { createAssessmentInvitation, discoverableCandidateUserId, listCompanyInvitations, requireDiscoveryAccess } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { companyAssessmentInvitationListSchema, companyInvitationQuerySchema, createAssessmentInvitationSchema } from "@skillprove/validation";
import { requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { notFound, ok } from "../../../../../../lib/http";
import { presentCompanyInvitations } from "../../../../../../lib/invitations";
import { contentLocale, parseBody, parseQuery, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/**
 * The company's assessment invitations, newest first (optionally for one assessment, status or
 * candidate), after expiring overdue ones, each with the compact result the candidate consented to.
 * Owners, admins and recruiters of a verified company. `profileId` lists only invitations whose
 * candidate this company can see now: a candidate who has since hidden their profile gives an
 * empty list, the same as an unknown ID, so the filter never links a hidden candidate to a profile.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const query = parseQuery(request, companyInvitationQuerySchema);
  const { profileId, ...filters } = query;
  let candidateUserId: string | undefined;
  if (profileId) {
    const profile = await db.candidateProfile.findUnique({ where: { id: profileId }, select: { userId: true } });
    if (!profile) return ok(companyAssessmentInvitationListSchema.parse({ items: [] }));
    candidateUserId = profile.userId;
  }
  const records = await listCompanyInvitations(db, user.id, scope.companyId, { ...filters, candidateUserId });
  const items = await presentCompanyInvitations(db, user.id, records, contentLocale(request, user));
  // Hidden candidates are presented without a profile ID, so they never match.
  return ok(companyAssessmentInvitationListSchema.parse({ items: profileId ? items.filter((i) => i.candidate.profileId === profileId) : items }));
});

/**
 * Invites a candidate (by profile ID) to the latest published version of one of the company's own
 * assessments: deadline 3 to 30 days (14 by default), optional passing score. 404 for any candidate
 * the company may not invite (not discoverable, private, suspended, unknown, or one of its own
 * active or suspended members) or assessment it may
 * not use. INVITATION_OPEN, INVITATION_WAIT, RATE_LIMITED (30 per 24 hours). The candidate is
 * notified; audited (IDs only).
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.recruit);
  const db = requireDb();
  await requireDiscoveryAccess(db, user.id, scope.companyId);
  const body = await parseBody(request, createAssessmentInvitationSchema);
  const candidateUserId = await discoverableCandidateUserId(db, scope.companyId, body.profileId);
  if (!candidateUserId) throw notFound();
  const record = await createAssessmentInvitation(db, user.id, scope.companyId, {
    assessmentId: body.assessmentId,
    candidateUserId,
    deadlineDays: body.deadlineDays,
    passingScore: body.passingScore,
  });
  const [item] = await presentCompanyInvitations(db, user.id, [record], contentLocale(request, user));
  return ok(item, 201);
});
