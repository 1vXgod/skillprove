import { describe, expect, it } from "vitest";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "../repositories/notifications";
import { createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("notifications", () => {
  const db = useTestDatabase();

  /** `count` notifications for the user, one second apart, oldest first. Returns their IDs newest first. */
  async function seed(userId: string, count: number) {
    const base = Date.now() - count * 1000;
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const row = await db.notification.create({
        data: { userId, type: "SYSTEM", template: "notifications.companyVerified", payload: { companyId: crypto.randomUUID() }, createdAt: new Date(base + i * 1000) },
      });
      ids.push(row.id);
    }
    return ids.reverse();
  }

  it("pages the user's own notifications newest first, with the unread count of all of them", async () => {
    const user = await createUser(db);
    const other = await createUser(db);
    const ids = await seed(user.id, 5);
    await seed(other.id, 2);

    const first = await listNotifications(db, user.id, { limit: 2 });
    expect(first.items.map((n) => n.id)).toEqual(ids.slice(0, 2));
    expect(first.unreadCount).toBe(5);
    expect(first.nextCursor).toBe(ids[1]);

    const second = await listNotifications(db, user.id, { cursor: first.nextCursor ?? "", limit: 2 });
    expect(second.items.map((n) => n.id)).toEqual(ids.slice(2, 4));
    const last = await listNotifications(db, user.id, { cursor: second.nextCursor ?? "", limit: 2 });
    expect(last.items.map((n) => n.id)).toEqual(ids.slice(4));
    expect(last.nextCursor).toBeNull();
  });

  it("orders rows with the same time by ID, so no page skips or repeats one", async () => {
    const user = await createUser(db);
    const at = new Date();
    for (let i = 0; i < 4; i++) await db.notification.create({ data: { userId: user.id, type: "SYSTEM", template: "notifications.companyVerified", createdAt: at } });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listNotifications(db, user.id, { cursor, limit: 1 });
      seen.push(...page.items.map((n) => n.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);
  });

  it("gives an empty page for another user's cursor", async () => {
    const user = await createUser(db);
    const other = await createUser(db);
    await seed(user.id, 2);
    const [foreign] = await seed(other.id, 1);
    const page = await listNotifications(db, user.id, { cursor: foreign, limit: 10 });
    expect(page.items).toEqual([]);
    expect(page.nextCursor).toBeNull();
    expect(page.unreadCount).toBe(2);
  });

  it("marks only the user's own notification read, and keeps the first time on a repeat", async () => {
    const user = await createUser(db);
    const other = await createUser(db);
    const [mine] = await seed(user.id, 1);
    const [theirs] = await seed(other.id, 1);

    expect(await markNotificationRead(db, user.id, theirs ?? "")).toBeNull();
    expect((await db.notification.findUniqueOrThrow({ where: { id: theirs } })).readAt).toBeNull();

    const firstTime = new Date("2026-11-30T10:00:00Z");
    expect((await markNotificationRead(db, user.id, mine ?? "", firstTime))?.readAt).toEqual(firstTime);
    expect((await markNotificationRead(db, user.id, mine ?? "", new Date("2026-12-01T10:00:00Z")))?.readAt).toEqual(firstTime);
  });

  it("marks all the user's unread notifications read and leaves other users' alone", async () => {
    const user = await createUser(db);
    const other = await createUser(db);
    await seed(user.id, 3);
    await seed(other.id, 2);
    expect(await markAllNotificationsRead(db, user.id)).toBe(3);
    expect(await markAllNotificationsRead(db, user.id)).toBe(0);
    expect((await listNotifications(db, user.id, { limit: 10 })).unreadCount).toBe(0);
    expect((await listNotifications(db, other.id, { limit: 10 })).unreadCount).toBe(2);
  });
});
