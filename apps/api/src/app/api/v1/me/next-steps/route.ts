import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { buildNextSteps } from "../../../../../lib/next-steps";
import { contentLocale, requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** "What to do next" for the signed-in user: at most six ranked items, each with the IDs its screen needs. */
export const GET = withAuth(async (request, user) => ok(await buildNextSteps(requireDb(), user.id, contentLocale(request, user))));
