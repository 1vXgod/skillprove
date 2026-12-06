/**
 * In-app notifications (Milestone 10, slice 5). A row stores a translation key (`template`) and a
 * payload of IDs only, never names, scores or text. This turns a stored row into what the apps
 * show: which message, and which screen it opens. Pure, so every rule is tested.
 *
 * Unknown templates and payloads that do not hold the expected IDs give `null`: the apps then show
 * a generic line with no link, rather than raw keys or a broken screen.
 */

/** Every template the API writes, without the `notifications.` prefix. Also the i18n keys. */
export const NOTIFICATION_MESSAGES = [
  "companyInvitation",
  "companyVerified",
  "companyRejected",
  "applicationReceived",
  "applicationShortlisted",
  "applicationDeclined",
  "assessmentInvitationReceived",
  "assessmentInvitationCancelled",
  "assessmentInvitationAccepted",
  "assessmentInvitationDeclined",
  "assessmentInvitationExpired",
  "assessmentInvitationCompleted",
] as const;
export type NotificationMessage = (typeof NOTIFICATION_MESSAGES)[number];

/** Where a notification leads. Each app maps these to its own routes; the target screen checks access again. */
export type NotificationTarget =
  /** Pending company invitations for the user. */
  | { kind: "myInvitations" }
  /** A company's verification status (owners). */
  | { kind: "companyVerification"; companyId: string }
  /** An application to one of the company's jobs (owners, admins, recruiters). */
  | { kind: "applicant"; companyId: string; jobPostId: string; applicationId: string }
  /** One of the candidate's own applications. */
  | { kind: "myApplication"; jobPostId: string; applicationId: string }
  /** One of the candidate's own assessment invitations. */
  | { kind: "myAssessmentInvitation"; invitationId: string }
  /** An assessment invitation the company sent (owners, admins, recruiters). */
  | { kind: "companyAssessmentInvitation"; companyId: string; invitationId: string };
export type NotificationTargetKind = NotificationTarget["kind"];

export interface PresentedNotification {
  message: NotificationMessage | null;
  target: NotificationTarget | null;
}

const PREFIX = "notifications.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function messageOf(template: string): NotificationMessage | null {
  if (!template.startsWith(PREFIX)) return null;
  const key = template.slice(PREFIX.length);
  return (NOTIFICATION_MESSAGES as readonly string[]).includes(key) ? (key as NotificationMessage) : null;
}

/** The named IDs from the payload, or null if any is missing or not a UUID. Other fields are ignored. */
function ids<K extends string>(payload: unknown, keys: readonly K[]): Record<K, string> | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const out = {} as Record<K, string>;
  for (const key of keys) {
    const value = (payload as Record<string, unknown>)[key];
    if (typeof value !== "string" || !UUID.test(value)) return null;
    out[key] = value.toLowerCase();
  }
  return out;
}

function targetOf(message: NotificationMessage, payload: unknown): NotificationTarget | null {
  switch (message) {
    case "companyInvitation":
      return { kind: "myInvitations" };
    case "companyVerified":
    case "companyRejected": {
      const found = ids(payload, ["companyId"]);
      return found && { kind: "companyVerification", ...found };
    }
    case "applicationReceived": {
      const found = ids(payload, ["companyId", "jobPostId", "applicationId"]);
      return found && { kind: "applicant", ...found };
    }
    case "applicationShortlisted":
    case "applicationDeclined": {
      const found = ids(payload, ["jobPostId", "applicationId"]);
      return found && { kind: "myApplication", ...found };
    }
    case "assessmentInvitationReceived":
    case "assessmentInvitationCancelled": {
      const found = ids(payload, ["invitationId"]);
      return found && { kind: "myAssessmentInvitation", ...found };
    }
    case "assessmentInvitationAccepted":
    case "assessmentInvitationDeclined":
    case "assessmentInvitationExpired":
    case "assessmentInvitationCompleted": {
      const found = ids(payload, ["companyId", "invitationId"]);
      return found && { kind: "companyAssessmentInvitation", ...found };
    }
  }
}

/** The message and the screen for a stored notification. */
export function presentNotification(template: string, payload: unknown): PresentedNotification {
  const message = messageOf(template);
  if (!message) return { message: null, target: null };
  return { message, target: targetOf(message, payload) };
}

/** The unread count as a badge shows it: nothing at zero, "99+" above 99. */
export function unreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}
