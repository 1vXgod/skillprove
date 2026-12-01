import { hitRateLimit, openSharedPassport, peekRateLimit } from "@skillprove/database";
import { sharedSkills } from "@skillprove/shared";
import { sharedPassportSchema } from "@skillprove/validation";
import { ApiError, notFound, ok, withErrorHandling } from "../../../../lib/http";
import { clientAddressKey, hashShareToken, isShareToken, withPrivateHeaders } from "../../../../lib/passport-share";
import { contentLocale, requireDb } from "../../../../lib/request";

export const dynamic = "force-dynamic";

const LOADS_PER_MINUTE = 30;
const FAILED_LOOKUPS_PER_10_MINUTES = 10;
const tooMany = () => new ApiError("RATE_LIMITED", "Too many requests. Try again later.", 429);

/**
 * The public side of a share link (decided 2026-12-01). The token comes in the X-Passport-Token
 * header: the page keeps it in the URL fragment, so it never reaches a log, and this code never
 * logs it. Per hashed client address: 30 loads a minute, and after 10 failed lookups in 10 minutes
 * every lookup is refused until the window ends, valid tokens included. Unknown, revoked, expired,
 * missing and malformed tokens get the same 404. Verified skills with a level only; no score, no
 * identity. Public on purpose: listed in public-routes.ts.
 */
const handler = withErrorHandling(async (request: Request) => {
  const db = requireDb();
  const address = clientAddressKey(request);
  const failKey = `passport:fail:${address}`;
  if ((await peekRateLimit(db, failKey, 600_000)) >= FAILED_LOOKUPS_PER_10_MINUTES) throw tooMany();
  if ((await hitRateLimit(db, `passport:load:${address}`, 60_000)) > LOADS_PER_MINUTE) throw tooMany();

  const token = request.headers.get("x-passport-token");
  const shared = isShareToken(token) ? await openSharedPassport(db, hashShareToken(token), contentLocale(request, { locale: "sq" })) : null;
  if (!shared) {
    await hitRateLimit(db, failKey, 600_000);
    throw notFound();
  }
  return ok(
    sharedPassportSchema.parse({
      skills: sharedSkills(shared.verified),
      link: { createdAt: shared.link.createdAt.toISOString(), expiresAt: shared.link.expiresAt?.toISOString() ?? null },
    }),
  );
});

export const GET = async (request: Request) => withPrivateHeaders(await handler(request));
