import type { Prisma, PrismaClient } from "../generated/prisma/client";
import { listVerifiedSkills } from "./skill-passport";
import type { SkillLocale } from "./skills";

/**
 * Shareable Skill Passport links (Milestone 11a, decided 2026-12-01). Only the SHA-256 of a
 * token is stored; the API makes the token and hashes it. The database also enforces the limit of
 * 5 active links, frozen fields and final revoke (migration 20261204100000_passport_share_links).
 * Audit records hold IDs only, never the token or its hash.
 */

export class PassportLinkError extends Error {
  constructor(readonly reason: "limit") {
    super(reason);
    this.name = "PassportLinkError";
  }
}

export interface PassportLinkRecord {
  id: string;
  label: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  viewCount: number;
  lastViewedAt: Date | null;
}

const select = { id: true, label: true, expiresAt: true, revokedAt: true, createdAt: true, viewCount: true, lastViewedAt: true } satisfies Prisma.PassportShareLinkSelect;
const active = (now: Date) => ({ revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }) satisfies Prisma.PassportShareLinkWhereInput;

function audit(tx: Prisma.TransactionClient, userId: string, action: string, linkId: string) {
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId: userId, targetType: "passport_share_link", targetId: linkId, metadata: {} } });
}

/**
 * Creates a link. `now` is also its creation time, so a 30-day link lasts exactly 30 days.
 * `PassportLinkError("limit")` when the user already has 5 active ones.
 */
export async function createPassportShareLink(db: PrismaClient, userId: string, input: { tokenHash: string; label: string; expiresAt: Date | null }, now = new Date()): Promise<PassportLinkRecord> {
  try {
    return await db.$transaction(async (tx) => {
      const link = await tx.passportShareLink.create({ data: { userId, tokenHash: input.tokenHash, label: input.label, expiresAt: input.expiresAt, createdAt: now }, select });
      await audit(tx, userId, "passport_link.created", link.id);
      return link;
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("passport_link_limit")) throw new PassportLinkError("limit");
    throw error;
  }
}

/** The user's links that are not revoked (active and expired), newest first. */
export function listPassportShareLinks(db: PrismaClient, userId: string): Promise<PassportLinkRecord[]> {
  return db.passportShareLink.findMany({ where: { userId, revokedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select });
}

/** Revokes one of the user's links; repeating is harmless. False if it is not theirs. */
export async function revokePassportShareLink(db: PrismaClient, userId: string, linkId: string, now = new Date()): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const link = await tx.passportShareLink.findFirst({ where: { id: linkId, userId }, select: { id: true, revokedAt: true } });
    if (!link) return false;
    if (!link.revokedAt) {
      await tx.passportShareLink.update({ where: { id: link.id }, data: { revokedAt: now } });
      await audit(tx, userId, "passport_link.revoked", link.id);
    }
    return true;
  });
}

/**
 * For the public page: the active link with this token hash, counted as one view, and its owner's
 * verified skills. Null for unknown, revoked and expired links alike.
 */
export async function openSharedPassport(db: PrismaClient, tokenHash: string, locale: SkillLocale, now = new Date()) {
  const link = await db.passportShareLink.findFirst({ where: { tokenHash, ...active(now) }, select: { id: true, userId: true, createdAt: true, expiresAt: true } });
  if (!link) return null;
  await db.passportShareLink.update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: now } });
  const verified = await listVerifiedSkills(db, link.userId, locale);
  return {
    link: { createdAt: link.createdAt, expiresAt: link.expiresAt },
    verified: verified.map((v) => ({ name: v.skill.name, score: v.score, confidence: v.confidence, outdated: v.evidenceStatus === "OUTDATED", lastVerifiedAt: new Date(v.lastVerifiedAt) })),
  };
}

/**
 * Counts one request in a fixed window and returns the window's total, in one atomic statement.
 * The key must already be hashed (no raw addresses here). Windows older than the current one for
 * the same key are removed on the way, so the table stays small.
 */
export async function hitRateLimit(db: PrismaClient, key: string, windowMs: number, now = new Date()): Promise<number> {
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "rate_limit_buckets" ("key", "window_start", "count") VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT ("key", "window_start") DO UPDATE SET "count" = "rate_limit_buckets"."count" + 1
    RETURNING "count"`;
  await db.rateLimitBucket.deleteMany({ where: { key, windowStart: { lt: windowStart } } });
  return Number(row?.count ?? 0);
}

/** The current window's total without counting a request, for limits that only count failures. */
export async function peekRateLimit(db: PrismaClient, key: string, windowMs: number, now = new Date()): Promise<number> {
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const row = await db.rateLimitBucket.findUnique({ where: { key_windowStart: { key, windowStart } }, select: { count: true } });
  return row?.count ?? 0;
}
