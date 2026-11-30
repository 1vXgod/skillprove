import { markNotificationRead } from "@skillprove/database";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../lib/http";
import { toNotification } from "../../../../../../../lib/notifications";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ notificationId: string }>;

/** Marks one of the user's own notifications read; repeating keeps the first time. Anyone else's is NOT_FOUND. */
export const POST = withAuth(async (_request, user, context: Context) => {
  const { notificationId } = await context.params;
  const record = await markNotificationRead(requireDb(), user.id, idFromUrl(notificationId));
  if (!record) throw notFound();
  return ok(toNotification(record));
});
