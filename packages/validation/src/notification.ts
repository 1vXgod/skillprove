import { NOTIFICATION_MESSAGES } from "@skillprove/shared";
import { z } from "zod";
import { msg } from "./candidate";

// ---------------------------------------------------------------------------
// In-app notifications (Milestone 10, slice 5). The API sends what to show and where it leads,
// worked out by `presentNotification`; the stored payload itself is never sent.
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });

export const notificationTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("myInvitations") }),
  z.object({ kind: z.literal("companyVerification"), companyId: z.uuid() }),
  z.object({ kind: z.literal("applicant"), companyId: z.uuid(), jobPostId: z.uuid(), applicationId: z.uuid() }),
  z.object({ kind: z.literal("myApplication"), jobPostId: z.uuid(), applicationId: z.uuid() }),
  z.object({ kind: z.literal("myAssessmentInvitation"), invitationId: z.uuid() }),
  z.object({ kind: z.literal("companyAssessmentInvitation"), companyId: z.uuid(), invitationId: z.uuid() }),
]);

/** `message` is null for a notification this version does not know; apps show a generic line then. */
export const notificationSchema = z.object({
  id: z.uuid(),
  message: z.enum(NOTIFICATION_MESSAGES).nullable(),
  target: notificationTargetSchema.nullable(),
  readAt: timestamp.nullable(),
  createdAt: timestamp,
});
export type Notification = z.infer<typeof notificationSchema>;

/** Newest first. `unreadCount` covers all the user's notifications, not just this page. */
export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.uuid().nullable(),
  unreadCount: z.number().int().min(0),
});
export type NotificationList = z.infer<typeof notificationListSchema>;

export const notificationListQuerySchema = z.object({
  /** The last notification of the previous page. */
  cursor: z.uuid(msg("invalidChoice")).optional(),
  limit: z.coerce.number(msg("invalidChoice")).int(msg("invalidChoice")).min(1, msg("invalidChoice")).max(50, msg("invalidChoice")).default(20),
});

export const notificationsMarkedSchema = z.object({ unreadCount: z.literal(0) });
