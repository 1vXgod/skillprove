import { listMyCompanies } from "@skillprove/database";
import { myCompanyListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The signed-in user's active memberships, with company names for the company switcher. */
export const GET = withAuth(async (_request, user) => {
  return ok(myCompanyListSchema.parse({ items: await listMyCompanies(requireDb(), user.id) }));
});
