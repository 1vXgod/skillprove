import { listNotifications } from "@skillprove/database";
import { notificationListQuerySchema, notificationListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { toNotification } from "../../../../../lib/notifications";
import { parseQuery, requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The signed-in user's notifications, newest first, with their unread count. `?cursor=` is the previous page's `nextCursor`. */
export const GET = withAuth(async (request, user) => {
  const { cursor, limit } = parseQuery(request, notificationListQuerySchema);
  const page = await listNotifications(requireDb(), user.id, { cursor, limit });
  return ok(notificationListSchema.parse({ items: page.items.map(toNotification), nextCursor: page.nextCursor, unreadCount: page.unreadCount }));
});
