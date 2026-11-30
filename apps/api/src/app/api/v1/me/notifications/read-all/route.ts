import { markAllNotificationsRead } from "@skillprove/database";
import { notificationsMarkedSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../lib/auth/guards";
import { ok } from "../../../../../../lib/http";
import { requireDb } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

/** Marks all the user's unread notifications read. */
export const POST = withAuth(async (_request, user) => {
  await markAllNotificationsRead(requireDb(), user.id);
  return ok(notificationsMarkedSchema.parse({ unreadCount: 0 }));
});
