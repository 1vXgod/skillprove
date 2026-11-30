import { applyRequestSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../lib/auth/guards";
import { idFromUrl } from "../../../../../../lib/companies/invitations";
import { ok } from "../../../../../../lib/http";
import { applyWithPreview, buildApplyPreview, toMyApplication } from "../../../../../../lib/jobs/apply";
import { contentLocale, parseBody, requireDb, type RouteContext } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

type Context = RouteContext<{ jobId: string }>;

/**
 * Before applying: exactly what the company will see (the profile under the candidate's settings)
 * and the fit it will get, with a `previewId`. 404 unless the job is open; 409 PROFILE_REQUIRED
 * without a profile.
 */
export const GET = withAuth(async (request, user, context: Context) => {
  const { jobId } = await context.params;
  const { preview } = await buildApplyPreview(requireDb(), user.id, idFromUrl(jobId), contentLocale(request, user));
  return ok(preview);
});

/**
 * Applies: `{ confirm: true, previewId }`. Stores the fit snapshot and the consent record (when,
 * and exactly what the preview showed). PREVIEW_CHANGED if that changed since; ALREADY_APPLIED for a
 * second application; JOB_NOT_OPEN once the job closed or paused.
 */
export const POST = withAuth(async (request, user, context: Context) => {
  const { jobId } = await context.params;
  const { previewId } = await parseBody(request, applyRequestSchema);
  const application = await applyWithPreview(requireDb(), user.id, idFromUrl(jobId), previewId, contentLocale(request, user));
  return ok(toMyApplication(application), 201);
});
