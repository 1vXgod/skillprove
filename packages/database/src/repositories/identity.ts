import { Prisma, type PrismaClient } from "../generated/prisma/client";

export interface VerifiedIdentity {
  /** The identity provider's stable user ID. */
  authSubject: string;
  /** The primary email, only if the provider has verified it. */
  verifiedEmail: string | null;
}

const MAX_ATTEMPTS = 3;

/**
 * Prisma's defaults (2s to get a connection, 5s in total) are too short when a Neon compute is
 * waking or the network is slow, and each statement in a transaction is a round trip.
 */
export const IDENTITY_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Creates or updates the local user. Matching is on `authSubject` only: accounts are never
 * merged by email. A verified email already held by another user is not stored, and stays
 * null until resolved. Repeating a call changes nothing and writes no audit record.
 */
export async function syncIdentity(client: PrismaClient, identity: VerifiedIdentity) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await client.$transaction((tx) => syncOnce(tx, identity), IDENTITY_TRANSACTION_OPTIONS);
    } catch (error) {
      // Concurrent deliveries can race on a unique key. The next attempt sees the winner's row.
      if (!isUniqueViolation(error) || attempt === MAX_ATTEMPTS) throw error;
    }
  }
}

async function syncOnce(tx: Prisma.TransactionClient, identity: VerifiedIdentity) {
  const { authSubject } = identity;
  const wantedEmail = identity.verifiedEmail?.trim().toLowerCase() || null;

  const existing = await tx.user.findUnique({ where: { authSubject } });
  const holder = wantedEmail ? await tx.user.findUnique({ where: { email: wantedEmail } }) : null;
  const hasConflict = holder !== null && holder.id !== existing?.id;
  const email = hasConflict ? null : wantedEmail;

  if (existing && existing.email === email) return existing;

  const user = existing
    ? await tx.user.update({ where: { id: existing.id }, data: { email } })
    : await tx.user.create({ data: { authSubject, email } });

  const audit = { actorType: "SYSTEM" as const, targetType: "user", targetId: user.id };
  await tx.auditLog.create({
    data: { ...audit, action: existing ? "identity.email_changed" : "identity.user_created" },
  });
  if (hasConflict) {
    await tx.auditLog.create({ data: { ...audit, action: "identity.email_conflict" } });
  }
  return user;
}

/**
 * Carries out the account deletion policy in docs/database.md. Evaluations and audit records
 * remain with no direct identity attached. Safe to repeat: once anonymized, the user no
 * longer matches `authSubject`, so nothing further happens.
 */
export async function anonymizeIdentity(client: PrismaClient, authSubject: string) {
  return client.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { authSubject } });
    if (!user) return null;
    const now = new Date();
    const userId = user.id;

    await tx.candidateProfile.deleteMany({ where: { userId } });
    await tx.userSkill.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.userDevice.deleteMany({ where: { userId } });
    // Share links point at the candidate's verified skills; they stop working with the account.
    await tx.passportShareLink.deleteMany({ where: { userId } });
    // Invitations hold what the candidate agreed the company would see, and saved entries point at
    // them; both go with the account.
    await tx.assessmentInvitation.deleteMany({ where: { candidateUserId: userId } });
    await tx.savedCandidate.deleteMany({ where: { candidateUserId: userId } });
    // Applications hold the consent record (what the company was shown), so they go with the account.
    await tx.jobApplication.deleteMany({ where: { candidateUserId: userId } });

    const ownAttempt = { candidateUserId: userId };
    await tx.assessmentSubmission.updateMany({
      where: { attempt: ownAttempt, contentErasedAt: null },
      data: { responses: Prisma.DbNull, contentErasedAt: now },
    });
    await tx.evaluationEvidence.updateMany({
      where: { evaluation: { attempt: ownAttempt }, contentErasedAt: null },
      data: { excerpt: null, contentErasedAt: now },
    });
    await tx.fileAsset.updateMany({
      where: { ownerUserId: userId, deletedAt: null },
      data: { status: "DELETED", deletedAt: now },
    });

    // Anonymized before the memberships go, so the last-owner trigger lets them go: deleting an
    // account is never blocked. A company whose only active owner this was is left without one
    // until a platform administrator assigns another; it is recorded below so it can be found.
    const anonymized = await tx.user.update({
      where: { id: userId },
      data: { status: "ANONYMIZED", anonymizedAt: now, email: null, authSubject: null },
    });

    const ownerships = await tx.companyMember.findMany({ where: { userId, role: "OWNER", status: "ACTIVE" }, select: { companyId: true } });
    await tx.companyMember.updateMany({
      where: { userId, status: { not: "REMOVED" } },
      data: { status: "REMOVED", removedAt: now },
    });
    for (const { companyId } of ownerships) {
      const ownersLeft = await tx.companyMember.count({ where: { companyId, role: "OWNER", status: "ACTIVE" } });
      if (ownersLeft === 0) {
        await tx.auditLog.create({ data: { action: "company.owner_missing", actorType: "SYSTEM", companyId, targetType: "company", targetId: companyId } });
      }
    }
    await tx.platformAdmin.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.auditLog.create({
      data: {
        action: "identity.user_anonymized",
        actorType: "SYSTEM",
        targetType: "user",
        targetId: userId,
      },
    });
    return anonymized;
  }, IDENTITY_TRANSACTION_OPTIONS);
}
