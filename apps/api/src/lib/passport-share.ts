import { createHash, createHmac, randomBytes } from "node:crypto";
import type { PassportLinkRecord } from "@skillprove/database";
import { passportLinkStatus } from "@skillprove/shared";
import { passportLinkSchema, type PassportLink } from "@skillprove/validation";
import { unavailable } from "./http";

/**
 * Share-link tokens and the public route's rate-limit keys (Milestone 11a, decided 2026-12-01).
 * A token is 32 random bytes (base64url, 256 bits); only its SHA-256 is stored. Nothing here logs
 * a token, a hash or an address.
 */

export const newShareToken = () => randomBytes(32).toString("base64url");
export const hashShareToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const isShareToken = (value: string | null): value is string => value !== null && /^[A-Za-z0-9_-]{43}$/.test(value);

/** Used only outside production, so local development and tests need no setup. */
const DEV_RATE_LIMIT_KEY = "skillprove-development-rate-limit-key";

/**
 * A keyed hash (HMAC-SHA256) of the client address, so rate-limit rows never hold an address and a
 * plain hash cannot be reversed by trying every IPv4 address. Production must set
 * RATE_LIMIT_HASH_KEY; without it the public route answers 503 rather than use a known key.
 */
export function clientAddressKey(request: Request): string {
  const secret = process.env.RATE_LIMIT_HASH_KEY || (process.env.NODE_ENV === "production" ? null : DEV_RATE_LIMIT_KEY);
  if (!secret) throw unavailable();
  // The platform sets X-Forwarded-For; its first entry is the client.
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return createHmac("sha256", secret).update(address).digest("hex");
}

export function toPassportLink(record: PassportLinkRecord, now = new Date()): PassportLink {
  return passportLinkSchema.parse({
    id: record.id,
    label: record.label,
    status: passportLinkStatus(record, now) === "expired" ? "expired" : "active",
    expiresAt: record.expiresAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    viewCount: record.viewCount,
    lastViewedAt: record.lastViewedAt?.toISOString() ?? null,
  });
}

/** Headers on every public passport response, errors included. */
export function withPrivateHeaders(response: Response): Response {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
