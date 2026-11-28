import type { InvitationRecord, MyInvitationRecord } from "@skillprove/database";
import { invitationSchema, myInvitationSchema, type Invitation, type MyInvitation } from "@skillprove/validation";
import { z } from "zod";
import { notFound } from "../http";

const dates = (record: InvitationRecord) => ({ expiresAt: record.expiresAt.toISOString(), createdAt: record.createdAt.toISOString() });

/** An invitation as the company sees it. Never the token. */
export function toInvitation(record: InvitationRecord): Invitation {
  return invitationSchema.parse({ id: record.id, email: record.email, role: record.role, status: record.status, ...dates(record) });
}

/** An invitation as its invitee sees it in the app. */
export function toMyInvitation(record: MyInvitationRecord): MyInvitation {
  return myInvitationSchema.parse({ ...toInvitation(record), companyId: record.companyId, companyName: record.companyName });
}

/** An ID from the URL is untrusted: anything that is not a UUID is simply not found. */
export function idFromUrl(value: string): string {
  if (!z.uuid().safeParse(value).success) throw notFound();
  return value;
}
