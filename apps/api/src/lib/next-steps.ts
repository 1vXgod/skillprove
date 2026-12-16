import {
  countPassportSkills,
  getOwnProfile,
  listCandidateInvitations,
  listJobFeed,
  listMyInvitations,
  listTakeableAssessments,
  listUnreadApplicationUpdates,
  takeableAssessmentsForSkills,
  type PrismaClient,
} from "@skillprove/database";
import { nextSteps, presentNotification, profileCompleteness, type NextStepsInput } from "@skillprove/shared";
import { nextStepsSchema, type NextSteps } from "@skillprove/validation";
import { presentMyInvitations } from "./invitations";
import { toFeedItem } from "./jobs/present";

/** How many of the candidate's best-fitting jobs "what to do next" looks at. */
const TOP_JOBS = 3;

/**
 * "What to do next" for the signed-in candidate (Milestone 11a). Gathers what the candidate already
 * sees elsewhere (their attempts, unread application updates, invitations to their email, their
 * profile, the top of their jobs feed with what would raise each fit) and lets `nextSteps` rank it.
 */
export async function buildNextSteps(db: PrismaClient, userId: string, locale: "sq" | "en"): Promise<NextSteps> {
  // First and on its own: it expires overdue invitations in a transaction, which must not share a
  // connection with the reads below (a single-connection database mixes their messages).
  const assessmentInvitationRecords = await listCandidateInvitations(db, userId);
  const [takeable, updates, invitations, profile, skillCount, feed] = await Promise.all([
    listTakeableAssessments(db, userId, locale),
    // More than the two shown, since updates whose application cannot be opened are left out below.
    listUnreadApplicationUpdates(db, userId, 10),
    listMyInvitations(db, userId),
    getOwnProfile(db, userId),
    countPassportSkills(db, userId),
    listJobFeed(db, userId, { offset: 0, limit: TOP_JOBS }),
  ]);

  const open = takeable.find((a) => a.openAttemptId);
  // Only invitations that need the candidate: pending ones, and accepted ones whose attempt is in progress.
  const assessmentInvitations = await presentMyInvitations(
    db,
    assessmentInvitationRecords.filter((r) => r.status === "PENDING" || (r.status === "ACCEPTED" && r.attempt?.status === "IN_PROGRESS")),
    locale,
  );
  const invitedOpen = assessmentInvitations.find((i) => i.attempt?.status === "IN_PROGRESS");
  const links = await takeableAssessmentsForSkills(db, userId, [...new Set(feed.items.flatMap((e) => e.fit.raise.map((r) => r.skillId)))]);
  const jobs = feed.items.map((entry) => {
    const item = toFeedItem(entry, locale);
    const names = new Map(item.skills.map((s) => [s.skillId, s.name]));
    return {
      jobId: item.id,
      title: item.title,
      companyName: item.company.name,
      fit: entry.fit.fit,
      raise: entry.fit.raise.map((r) => ({ skillName: names.get(r.skillId) ?? r.skillId, gain: r.gain, assessment: links.get(r.skillId) ?? null })),
    };
  });

  const applicationUpdates: NextStepsInput["applicationUpdates"] = updates.flatMap((n) => {
    const { message, target } = presentNotification(n.template, n.payload);
    if (target?.kind !== "myApplication") return [];
    return [{ notificationId: n.id, applicationId: target.applicationId, status: message === "applicationShortlisted" ? ("SHORTLISTED" as const) : ("DECLINED" as const) }];
  });

  const items = nextSteps({
    openAttempt: open?.openAttemptId
      ? { attemptId: open.openAttemptId, assessmentId: open.assessmentId, title: open.title }
      : invitedOpen?.attempt
        ? { attemptId: invitedOpen.attempt.id, assessmentId: invitedOpen.assessment.id, title: invitedOpen.assessment.title }
        : null,
    assessmentInvitations: assessmentInvitations
      .filter((i) => i.status === "PENDING")
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
      .map((i) => ({ invitationId: i.id, companyName: i.company.name, assessmentTitle: i.assessment.title, deadline: i.deadline })),
    applicationUpdates,
    pendingInvitations: invitations.length,
    completeness: profileCompleteness(profile, skillCount),
    jobs,
  });
  return nextStepsSchema.parse({ items });
}
