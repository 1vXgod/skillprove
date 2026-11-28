import { submitVerificationRequest } from "@skillprove/database";
import { COMPANY_ROLE_SETS } from "@skillprove/permissions";
import { verificationRequestSchema, verificationStatusSchema } from "@skillprove/validation";
import { requireCompanyMembership, requireCompanyRole, withAuth } from "../../../../../../lib/auth/guards";
import { notFound, ok } from "../../../../../../lib/http";
import { parseBody, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ companyId: string }>;

/** The verification status and latest decision, for any member. The contact email is not included. */
export const GET = withAuth(async (_request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyMembership(user, companyId);
  const status = await scope.getVerificationStatus();
  if (!status) throw notFound();
  return ok(
    verificationStatusSchema.parse({
      status: status.status,
      verifiedAt: status.verifiedAt?.toISOString() ?? null,
      latest: status.latest && {
        status: status.latest.status,
        reviewNote: status.latest.reviewNote,
        createdAt: status.latest.createdAt.toISOString(),
        reviewedAt: status.latest.reviewedAt?.toISOString() ?? null,
      },
    }),
  );
});

/**
 * Asks the SkillProve team to verify the company (OWNER only). The company becomes PENDING.
 * 409 while a request is pending or once verified; 400 if the email is not on the website's domain.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { companyId } = await context.params;
  const { scope } = await requireCompanyRole(user, companyId, COMPANY_ROLE_SETS.requestVerification);
  const input = await parseBody(request, verificationRequestSchema);
  const created = await submitVerificationRequest(requireDb(), user.id, scope.companyId, input);
  return ok({ id: created.id, status: created.status, createdAt: created.createdAt.toISOString() }, 201);
});
