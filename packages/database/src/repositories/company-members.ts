import type { Prisma, PrismaClient } from "../generated/prisma/client";
import type { CompanyMemberStatus, CompanyRole } from "../generated/prisma/enums";
import { CompanyDataError } from "./companies";

/**
 * The company team. The API lets only owners and admins call the write functions; these add the
 * rules that depend on who is changed:
 * - nobody changes, suspends or removes their own membership;
 * - only an OWNER makes someone an OWNER, or changes, suspends or removes an OWNER;
 * - a company always keeps at least one active OWNER (also a database trigger, migration
 *   `20261129100000_company_last_owner`, for races and code that bypasses these functions).
 * Removed members keep their row (status REMOVED, `removedAt`), so history stays explainable.
 */

export interface CompanyMemberRecord {
  id: string;
  userId: string;
  /** The member's verified email, shown to their own team only. Null once anonymized. */
  email: string | null;
  role: CompanyRole;
  status: CompanyMemberStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemberChange {
  role?: CompanyRole;
  status?: "ACTIVE" | "SUSPENDED";
}

const memberSelect = {
  id: true,
  userId: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { email: true } },
} as const satisfies Prisma.CompanyMemberSelect;

type MemberRow = Prisma.CompanyMemberGetPayload<{ select: typeof memberSelect }>;
const toRecord = ({ user, ...row }: MemberRow): CompanyMemberRecord => ({ ...row, email: user.email });

/** Active and suspended members, owners first, then by when they joined. Removed ones are left out. */
export async function listCompanyMembers(db: PrismaClient, companyId: string): Promise<CompanyMemberRecord[]> {
  const rows = await db.companyMember.findMany({
    where: { companyId, status: { not: "REMOVED" } },
    orderBy: [{ createdAt: "asc" }],
    select: memberSelect,
  });
  const rank = (role: CompanyRole) => (role === "OWNER" ? 0 : 1);
  return rows.map(toRecord).sort((a, b) => rank(a.role) - rank(b.role));
}

/** The trigger's message, if this error came from it. */
function isLastOwnerViolation(error: unknown): boolean {
  return error instanceof Error && error.message.includes("company_last_owner");
}

async function loadForChange(tx: Prisma.TransactionClient, actorUserId: string, companyId: string, memberId: string) {
  const [actor, target] = await Promise.all([
    tx.companyMember.findUnique({ where: { companyId_userId: { companyId, userId: actorUserId } }, select: { role: true, status: true } }),
    tx.companyMember.findFirst({ where: { id: memberId, companyId, status: { not: "REMOVED" } }, select: { ...memberSelect } }),
  ]);
  if (!actor || actor.status !== "ACTIVE") throw new CompanyDataError("forbidden");
  if (!target) throw new CompanyDataError("not_found");
  if (target.userId === actorUserId) throw new CompanyDataError("forbidden", "self");
  return { actor, target };
}

/** Throws `last_owner` when the company would have no active OWNER left. */
async function assertOwnerRemains(tx: Prisma.TransactionClient, companyId: string, memberId: string) {
  const others = await tx.companyMember.count({ where: { companyId, role: "OWNER", status: "ACTIVE", id: { not: memberId } } });
  if (others === 0) throw new CompanyDataError("last_owner");
}

function audit(tx: Prisma.TransactionClient, actorUserId: string, companyId: string, action: string, memberId: string, metadata: Prisma.InputJsonObject) {
  // IDs and enum values only: no emails.
  return tx.auditLog.create({ data: { action, actorType: "USER", actorId: actorUserId, companyId, targetType: "company_member", targetId: memberId, metadata } });
}

async function inTransaction<T>(db: PrismaClient, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(work);
  } catch (error) {
    if (isLastOwnerViolation(error)) throw new CompanyDataError("last_owner");
    throw error;
  }
}

/** Changes a member's role and/or suspends or reactivates them. */
export async function updateCompanyMember(db: PrismaClient, actorUserId: string, companyId: string, memberId: string, change: MemberChange): Promise<CompanyMemberRecord> {
  return inTransaction(db, async (tx) => {
    const { actor, target } = await loadForChange(tx, actorUserId, companyId, memberId);
    const role = change.role ?? target.role;
    const status = change.status ?? target.status;
    const touchesOwner = target.role === "OWNER" || role === "OWNER";
    if (touchesOwner && actor.role !== "OWNER") throw new CompanyDataError("forbidden", "owner");
    const losesActiveOwner = target.role === "OWNER" && target.status === "ACTIVE" && (role !== "OWNER" || status !== "ACTIVE");
    if (losesActiveOwner) await assertOwnerRemains(tx, companyId, memberId);
    if (role === target.role && status === target.status) return toRecord(target);

    const updated = await tx.companyMember.update({ where: { id: memberId }, data: { role, status }, select: memberSelect });
    await audit(tx, actorUserId, companyId, "company.member_updated", memberId, { from: { role: target.role, status: target.status }, to: { role, status } });
    return toRecord(updated);
  });
}

/** Removes a member: status REMOVED with `removedAt`. The row is kept. */
export async function removeCompanyMember(db: PrismaClient, actorUserId: string, companyId: string, memberId: string, now = new Date()): Promise<void> {
  await inTransaction(db, async (tx) => {
    const { actor, target } = await loadForChange(tx, actorUserId, companyId, memberId);
    if (target.role === "OWNER" && actor.role !== "OWNER") throw new CompanyDataError("forbidden", "owner");
    if (target.role === "OWNER" && target.status === "ACTIVE") await assertOwnerRemains(tx, companyId, memberId);
    await tx.companyMember.update({ where: { id: memberId }, data: { status: "REMOVED", removedAt: now } });
    await audit(tx, actorUserId, companyId, "company.member_removed", memberId, { role: target.role });
  });
}

/**
 * The signed-in user leaves the company: their membership becomes REMOVED (the row is kept, so
 * rejoining needs a new invitation). Active and suspended members can leave; the last active OWNER
 * cannot (`last_owner`; the database trigger also refuses it). Audited with IDs only.
 */
export async function leaveCompany(db: PrismaClient, userId: string, companyId: string, now = new Date()): Promise<void> {
  await inTransaction(db, async (tx) => {
    const own = await tx.companyMember.findFirst({ where: { companyId, userId, status: { not: "REMOVED" } }, select: { id: true, role: true, status: true } });
    if (!own) throw new CompanyDataError("not_found");
    if (own.role === "OWNER" && own.status === "ACTIVE") await assertOwnerRemains(tx, companyId, own.id);
    await tx.companyMember.update({ where: { id: own.id }, data: { status: "REMOVED", removedAt: now } });
    await audit(tx, userId, companyId, "company.member_left", own.id, { role: own.role });
  });
}
