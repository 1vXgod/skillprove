import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPassportShareLink, hitRateLimit, listPassportShareLinks, openSharedPassport, PassportLinkError, peekRateLimit, revokePassportShareLink } from "../repositories/passport-share";
import { anonymizeIdentity } from "../repositories/identity";
import { recordVerifiedSkillScore } from "../repositories/verified-skill-scores";
import { createCandidate, createCompletedEvaluation, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

const hash = () => randomBytes(32).toString("hex");

describe.skipIf(hasNoTestDatabase)("passport share links", () => {
  const db = useTestDatabase();
  const link = (userId: string, extra: { expiresAt?: Date | null; label?: string } = {}) =>
    createPassportShareLink(db, userId, { tokenHash: hash(), label: extra.label ?? "Interview", expiresAt: extra.expiresAt === undefined ? new Date(Date.now() + 86_400_000) : extra.expiresAt });

  // An expired link cannot be created (expiry must follow creation), so expiry is covered by the
  // status rules in packages/shared and the route tests.
  it("allows 5 active links, refuses a sixth, and counts revoked ones out", async () => {
    const user = await createUser(db);
    const links = [];
    for (let i = 0; i < 5; i++) links.push(await link(user.id));
    await expect(link(user.id)).rejects.toBeInstanceOf(PassportLinkError);

    expect(await revokePassportShareLink(db, user.id, links[0]!.id)).toBe(true);
    await link(user.id);
    expect((await listPassportShareLinks(db, user.id)).map((l) => l.id)).not.toContain(links[0]!.id);
    expect(await db.auditLog.count({ where: { action: "passport_link.created", actorId: user.id } })).toBe(6);
    expect(await db.auditLog.count({ where: { action: "passport_link.revoked", targetId: links[0]!.id } })).toBe(1);
  });

  it("revokes only the user's own link, once, and revoked is final", async () => {
    const user = await createUser(db);
    const other = await createUser(db);
    const mine = await link(user.id, { expiresAt: null });
    expect(await revokePassportShareLink(db, other.id, mine.id)).toBe(false);
    expect(await revokePassportShareLink(db, user.id, mine.id)).toBe(true);
    expect(await revokePassportShareLink(db, user.id, mine.id)).toBe(true);
    expect(await db.auditLog.count({ where: { action: "passport_link.revoked", targetId: mine.id } })).toBe(1);
    await expect(db.passportShareLink.update({ where: { id: mine.id }, data: { revokedAt: null } })).rejects.toThrow(/passport_link_revoked/);
  });

  it("keeps the token hash, label and expiry fixed, and never lowers the view count", async () => {
    const user = await createUser(db);
    const mine = await link(user.id);
    await expect(db.passportShareLink.update({ where: { id: mine.id }, data: { tokenHash: hash() } })).rejects.toThrow(/passport_link_frozen/);
    await expect(db.passportShareLink.update({ where: { id: mine.id }, data: { label: "Other" } })).rejects.toThrow(/passport_link_frozen/);
    await expect(db.passportShareLink.update({ where: { id: mine.id }, data: { expiresAt: null } })).rejects.toThrow(/passport_link_frozen/);
    await db.passportShareLink.update({ where: { id: mine.id }, data: { viewCount: 3 } });
    await expect(db.passportShareLink.update({ where: { id: mine.id }, data: { viewCount: 1 } })).rejects.toThrow(/passport_link_views/);
  });

  it("checks the hash and label format in the database", async () => {
    const user = await createUser(db);
    await expect(db.passportShareLink.create({ data: { userId: user.id, tokenHash: "not-a-hash", label: "Ok" } })).rejects.toThrow();
    await expect(db.passportShareLink.create({ data: { userId: user.id, tokenHash: hash(), label: " padded " } })).rejects.toThrow();
    await expect(db.passportShareLink.create({ data: { userId: user.id, tokenHash: hash(), label: "" } })).rejects.toThrow();
  });

  it("opens an active link once per view with the owner's verified skills, and nothing for revoked or unknown ones", async () => {
    const user = await createCandidate(db);
    const skill = await createSkill(db);
    const { evaluation } = await createCompletedEvaluation(db, { skillId: skill.id, candidateUserId: user.id, score: 70 });
    await recordVerifiedSkillScore(db, { userId: user.id, skillId: skill.id, score: 70, confidence: 60, highestDifficulty: "INTERMEDIATE", formulaVersion: "test", evidence: [{ evaluationId: evaluation.id, weight: 100 }] });
    const tokenHash = hash();
    const created = await createPassportShareLink(db, user.id, { tokenHash, label: "Interview", expiresAt: null });

    const first = await openSharedPassport(db, tokenHash, "en");
    expect(first?.verified).toEqual([expect.objectContaining({ score: 70, confidence: 60, outdated: false })]);
    await openSharedPassport(db, tokenHash, "en");
    const stored = await db.passportShareLink.findUniqueOrThrow({ where: { id: created.id } });
    expect(stored.viewCount).toBe(2);
    expect(stored.lastViewedAt).not.toBeNull();

    expect(await openSharedPassport(db, hash(), "en")).toBeNull();
    await revokePassportShareLink(db, user.id, created.id);
    expect(await openSharedPassport(db, tokenHash, "en")).toBeNull();
    expect((await db.passportShareLink.findUniqueOrThrow({ where: { id: created.id } })).viewCount).toBe(2);
  });

  it("deletes the links when the account is deleted", async () => {
    const subject = `user_${randomBytes(8).toString("hex")}`;
    const user = await db.user.create({ data: { authSubject: subject, email: `${subject}@test.invalid` } });
    await link(user.id);
    expect(await anonymizeIdentity(db, subject)).not.toBeNull();
    expect(await db.passportShareLink.count({ where: { userId: user.id } })).toBe(0);
  });

  it("counts requests per key and window atomically, and drops older windows", async () => {
    const key = `test:${hash()}`;
    const t0 = new Date("2026-12-01T10:00:10.000Z");
    const counts = await Promise.all(Array.from({ length: 5 }, () => hitRateLimit(db, key, 60_000, t0)));
    expect([...counts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(await peekRateLimit(db, key, 60_000, t0)).toBe(5);
    expect(await hitRateLimit(db, key, 60_000, new Date("2026-12-01T10:01:05.000Z"))).toBe(1);
    expect(await db.rateLimitBucket.count({ where: { key } })).toBe(1);
  });
});
