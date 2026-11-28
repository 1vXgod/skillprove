import { listPendingVerificationRequests } from "@skillprove/database";
import { verificationRequestAdminListSchema } from "@skillprove/validation";
import { requirePlatformAdmin, withAuth } from "../../../../../lib/auth/guards";
import { ok } from "../../../../../lib/http";
import { requireDb } from "../../../../../lib/request";

export const dynamic = "force-dynamic";

/** Pending verification requests with every detail the team checks (platform administrators only). */
export const GET = withAuth(async (_request, user) => {
  await requirePlatformAdmin(user);
  const items = await listPendingVerificationRequests(requireDb());
  return ok(
    verificationRequestAdminListSchema.parse({
      items: items.map((r) => ({
        id: r.id,
        companyId: r.companyId,
        companyName: r.companyName,
        companySlug: r.companySlug,
        legalName: r.legalName,
        registrationNumber: r.registrationNumber,
        websiteUrl: r.websiteUrl,
        contactEmail: r.contactEmail,
        createdAt: r.createdAt.toISOString(),
      })),
    }),
  );
});
