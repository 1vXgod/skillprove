import { createPassportShareLink, listPassportShareLinks, PassportLinkError } from "@skillprove/database";
import { passportLinkExpiry } from "@skillprove/shared";
import { passportLinkCreatedSchema, passportLinkCreateSchema, passportLinkListSchema } from "@skillprove/validation";
import { withAuth } from "../../../../../../lib/auth/guards";
import { ApiError, ok } from "../../../../../../lib/http";
import { hashShareToken, newShareToken, toPassportLink } from "../../../../../../lib/passport-share";
import { parseBody, requireDb } from "../../../../../../lib/request";

export const dynamic = "force-dynamic";

/** The user's share links (active and expired; revoked ones are gone), newest first. Never a token. */
export const GET = withAuth(async (_request, user) => {
  const now = new Date();
  const links = await listPassportShareLinks(requireDb(), user.id);
  return ok(passportLinkListSchema.parse({ items: links.map((l) => toPassportLink(l, now)) }));
});

/**
 * Creates a share link and returns its token this once; only the token's hash is kept. At most 5
 * active links (LINK_LIMIT). Private profiles can share: the link shows verified skills only.
 */
export const POST = withAuth(async (request, user) => {
  const input = await parseBody(request, passportLinkCreateSchema);
  const now = new Date();
  const token = newShareToken();
  try {
    const link = await createPassportShareLink(requireDb(), user.id, { tokenHash: hashShareToken(token), label: input.label, expiresAt: passportLinkExpiry(now, input.expiresInDays) }, now);
    return ok(passportLinkCreatedSchema.parse({ link: toPassportLink(link, now), token }), 201);
  } catch (error) {
    if (error instanceof PassportLinkError) throw new ApiError("LINK_LIMIT", "You already have 5 active links. Revoke one first.", 409);
    throw error;
  }
});
