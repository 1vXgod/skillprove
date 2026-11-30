import type { NotificationRecord } from "@skillprove/database";
import { presentNotification } from "@skillprove/shared";
import { notificationSchema, type Notification } from "@skillprove/validation";

/** What the apps get for a stored notification: the message and where it leads, never the raw payload. */
export function toNotification(record: NotificationRecord): Notification {
  const { message, target } = presentNotification(record.template, record.payload);
  return notificationSchema.parse({
    id: record.id,
    message,
    target,
    readAt: record.readAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  });
}
