import { revokePassportShareLink } from "@skillprove/database";
import { withAuth } from "../../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../../lib/companies/invitations";
import { notFound, ok } from "../../../../../../../lib/http";
import { requireDb, type RouteContext } from "../../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ linkId: string }>;

/** Revokes one of the user's share links; repeating is harmless. Anyone else's is NOT_FOUND. */
export const DELETE = withAuth(async (_request, user, context: Context) => {
  const { linkId } = await context.params;
  if (!(await revokePassportShareLink(requireDb(), user.id, idFromUrl(linkId)))) throw notFound();
  return ok({ revoked: true as const });
});
