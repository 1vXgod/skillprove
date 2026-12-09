/**
 * Assessment invitations (Milestone 12): how long a candidate has to take one, in days. The API, the
 * request schema and the web invite dialog all use these. The database triggers enforce the same numbers.
 */
export const INVITATION_DEADLINE_DEFAULT_DAYS = 14;
export const INVITATION_DEADLINE_MIN_DAYS = 3;
export const INVITATION_DEADLINE_MAX_DAYS = 30;
/** One company may send at most this many invitations in 24 hours, cancelled ones included. */
export const INVITATIONS_PER_DAY = 30;
