/**
 * Candidate discovery (Milestone 12). Reads (the list, one candidate and the saved list) are limited
 * per company, so one company's traffic never affects another's. Confirmed 2026-12-03.
 */
export const DISCOVERY_READS_PER_MINUTE = 60;
/** At most this many skills in one discovery filter. */
export const DISCOVERY_MAX_SKILL_FILTERS = 10;
export const DISCOVERY_PAGE_SIZE_DEFAULT = 20;
export const DISCOVERY_PAGE_SIZE_MAX = 50;
