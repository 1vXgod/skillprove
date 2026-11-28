import { createCompany } from "@skillprove/database";
import { companyCreateSchema } from "@skillprove/validation";
import { withAuth } from "../../../../lib/auth/guards";
import { toCompany } from "../../../../lib/companies/present";
import { ok } from "../../../../lib/http";
import { parseBody, requireDb } from "../../../../lib/request";

export const dynamic = "force-dynamic";

/**
 * Creates a company with the signed-in user as its OWNER (201). Needs a verified email
 * (403 EMAIL_UNVERIFIED) and allows a few companies per user per day (429 RATE_LIMITED). The
 * slug is generated; verification is requested separately.
 */
export const POST = withAuth(async (request, user) => {
  const input = await parseBody(request, companyCreateSchema);
  return ok(toCompany(await createCompany(requireDb(), user.id, input)), 201);
});
