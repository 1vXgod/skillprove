import { PROFILE_COMPLETENESS_ITEMS } from "@skillprove/shared";
import { z } from "zod";

// ---------------------------------------------------------------------------
// "What to do next" (Milestone 11a): the ranked items `nextSteps` in packages/shared builds.
// ---------------------------------------------------------------------------

export const nextStepSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("continueAttempt"), attemptId: z.uuid(), title: z.string() }),
  z.object({ kind: z.literal("assessmentInvitation"), invitationId: z.uuid(), companyName: z.string(), assessmentTitle: z.string(), deadline: z.iso.datetime() }),
  z.object({ kind: z.literal("applicationUpdate"), notificationId: z.uuid(), applicationId: z.uuid(), status: z.enum(["SHORTLISTED", "DECLINED"]) }),
  z.object({ kind: z.literal("companyInvitations"), count: z.number().int().positive() }),
  z.object({ kind: z.literal("finishProfile"), item: z.enum(PROFILE_COMPLETENESS_ITEMS), percent: z.number().int().min(0).max(100) }),
  z.object({ kind: z.literal("jobFit"), jobId: z.uuid(), title: z.string(), companyName: z.string(), fit: z.number().int().min(0).max(100) }),
  z.object({
    kind: z.literal("raiseFit"),
    assessmentId: z.uuid(),
    assessmentTitle: z.string(),
    skillName: z.string(),
    gain: z.number().int().positive(),
    jobId: z.uuid(),
    jobTitle: z.string(),
  }),
]);
export type NextStepItem = z.infer<typeof nextStepSchema>;

export const nextStepsSchema = z.object({ items: z.array(nextStepSchema).max(6) });
export type NextSteps = z.infer<typeof nextStepsSchema>;
