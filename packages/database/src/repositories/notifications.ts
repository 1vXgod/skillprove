import type { Prisma, PrismaClient } from "../generated/prisma/client";

/**
 * In-app notifications (Milestone 10, slice 5): a user reads and marks only their own. Other
 * modules write them, inside the transaction of what they report (applications, invitations,
 * verification). Rows hold a translation key and IDs only. Push comes in Milestone 11.
 */

export interface NotificationRecord {
  id: string;
  template: string;
  payload: Prisma.JsonValue;
  readAt: Date | null;
  createdAt: Date;
}

const select = { id: true, template: true, payload: true, readAt: true, createdAt: true } satisfies Prisma.NotificationSelect;

/**
 * The user's notifications, newest first. `cursor` is the last ID of the previous page; one that is
 * not the user's gives an empty page, so it reveals nothing about other users' rows.
 */
export async function listNotifications(
  db: PrismaClient,
  userId: string,
  options: { cursor?: string; limit: number },
): Promise<{ items: NotificationRecord[]; nextCursor: string | null; unreadCount: number }> {
  let after: Prisma.NotificationWhereInput = {};
  if (options.cursor) {
    const from = await db.notification.findFirst({ where: { id: options.cursor, userId }, select: { id: true, createdAt: true } });
    if (!from) return { items: [], nextCursor: null, unreadCount: await countUnread(db, userId) };
    after = { OR: [{ createdAt: { lt: from.createdAt } }, { createdAt: from.createdAt, id: { lt: from.id } }] };
  }
  const [rows, unreadCount] = await Promise.all([
    db.notification.findMany({ where: { userId, ...after }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: options.limit + 1, select }),
    countUnread(db, userId),
  ]);
  const items = rows.slice(0, options.limit);
  return { items, nextCursor: rows.length > options.limit ? (items[items.length - 1]?.id ?? null) : null, unreadCount };
}

function countUnread(db: PrismaClient, userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}

/** Marks one of the user's notifications read. Repeating keeps the first time. Null if it is not theirs. */
export async function markNotificationRead(db: PrismaClient, userId: string, notificationId: string, now = new Date()): Promise<NotificationRecord | null> {
  await db.notification.updateMany({ where: { id: notificationId, userId, readAt: null }, data: { readAt: now } });
  return db.notification.findFirst({ where: { id: notificationId, userId }, select });
}

/** Marks all the user's unread notifications read. Returns how many changed. */
export async function markAllNotificationsRead(db: PrismaClient, userId: string, now = new Date()): Promise<number> {
  const { count } = await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: now } });
  return count;
}

/** The user's unread shortlisted and declined notifications, newest first: "what to do next" lists them. */
export function listUnreadApplicationUpdates(db: PrismaClient, userId: string, limit: number): Promise<NotificationRecord[]> {
  return db.notification.findMany({
    where: { userId, readAt: null, type: "APPLICATION_UPDATE", template: { in: ["notifications.applicationShortlisted", "notifications.applicationDeclined"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select,
  });
}
