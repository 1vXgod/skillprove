import type { Translate } from "@skillprove/shared/i18n";
import type { InvitationConsent, MyAssessmentInvitation } from "@skillprove/validation";
import type { Href } from "expo-router";
import type { Tone } from "../components/ui";

/*
 * Assessment invitations on the phone (Milestone 12, slice 6). Pure, so the rules are tested:
 * which action an invitation offers, the status colours, and the accept preview's lines.
 */

export const INVITATION_STATUS_TONE: Record<MyAssessmentInvitation["status"], Tone> = {
  PENDING: "info",
  ACCEPTED: "warning",
  COMPLETED: "success",
  DECLINED: "neutral",
  EXPIRED: "neutral",
  CANCELLED: "neutral",
};

/**
 * What the candidate can do with an invitation now:
 * - `answer`: accept (after the preview) or decline;
 * - `start`: accepted, no attempt yet;
 * - `continue`: the attempt is in progress;
 * - `scoring`: the attempt was submitted and the result is not frozen yet;
 * - `none`: nothing left to do (completed, declined, expired, cancelled, or the attempt ran out).
 */
export type InvitationAction = "answer" | "start" | "continue" | "scoring" | "none";

export function invitationAction(invitation: Pick<MyAssessmentInvitation, "status" | "attempt">): InvitationAction {
  if (invitation.status === "PENDING") return "answer";
  if (invitation.status !== "ACCEPTED") return "none";
  if (!invitation.attempt) return "start";
  if (invitation.attempt.status === "IN_PROGRESS") return "continue";
  if (invitation.attempt.status === "SUBMITTED") return "scoring";
  return "none";
}

/** Open invitations first (still to answer, then accepted), then the rest, keeping the API's order within each. */
export function sortInvitations(list: readonly MyAssessmentInvitation[]): MyAssessmentInvitation[] {
  const rank = (i: MyAssessmentInvitation) => (i.status === "PENDING" ? 0 : i.status === "ACCEPTED" ? 1 : 2);
  return list
    .map((invitation, index) => ({ invitation, index }))
    .sort((a, b) => rank(a.invitation) - rank(b.invitation) || a.index - b.index)
    .map((entry) => entry.invitation);
}

/** Invitations that still need the candidate, for the count on Profile. */
export const openInvitationCount = (list: readonly MyAssessmentInvitation[]) => list.filter((i) => invitationAction(i) !== "none").length;

/**
 * The accept preview's list of what the company will see, built only from the preview the API
 * sent, so the screen shows exactly what accepting stores. Pass or fail appears only when the
 * company set a passing score; answers are always "never shared".
 */
export function previewLines(t: Translate, content: InvitationConsent, companyName: string): { key: string; text: string; shared: boolean }[] {
  const { conditions, writtenAnswers } = content.shown;
  return [
    { key: "score", text: t("myInvitations.preview.score"), shared: content.shown.overallScore },
    content.shown.passed && content.passingScore !== null
      ? { key: "passed", text: t("myInvitations.preview.passed", { score: content.passingScore }), shared: true }
      : { key: "passed", text: t("myInvitations.preview.noPassingScore"), shared: false },
    ...content.shown.skills.map((skill) => ({ key: `skill-${skill.skillId}`, text: t("myInvitations.preview.skill", { name: skill.name }), shared: true })),
    // Assessment integrity, item 4: the company also sees how the test was run.
    {
      key: "conditions",
      text:
        conditions.durationMinutes === null
          ? t("myInvitations.preview.conditionsNoLimit", { count: conditions.questionCount })
          : t(writtenAnswers ? "myInvitations.preview.conditionsReviewed" : "myInvitations.preview.conditions", { count: conditions.questionCount, minutes: conditions.durationMinutes }),
      shared: true,
    },
    // Milestone 13: with written questions, the company's reviewers read those answers (decision 5).
    writtenAnswers
      ? { key: "answers", text: t("myInvitations.preview.writtenAnswers", { company: companyName }), shared: true }
      : { key: "answers", text: t("myInvitations.preview.answers"), shared: content.shown.answers },
  ];
}

export const invitationRoute = (invitationId: string): Href => ({ pathname: "/invitations/detail", params: { invitationId } });
