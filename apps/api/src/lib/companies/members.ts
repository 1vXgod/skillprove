import type { CompanyMemberRecord } from "@skillprove/database";
import { companyMemberSchema, type CompanyMember } from "@skillprove/validation";

/** A member as the API sends it, marking the caller's own row (which cannot be changed). */
export function toMember(record: CompanyMemberRecord, callerUserId: string): CompanyMember {
  return companyMemberSchema.parse({
    id: record.id,
    userId: record.userId,
    email: record.email,
    role: record.role,
    status: record.status,
    isYou: record.userId === callerUserId,
    createdAt: record.createdAt.toISOString(),
  });
}
