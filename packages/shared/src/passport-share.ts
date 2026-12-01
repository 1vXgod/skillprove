import { skillMedal, type SkillMedal } from "./skill-medal";
import type { DifficultyLevel } from "./candidate";
import { verifiedSkillLevel } from "./verified-score";

/**
 * Shareable Skill Passport links (Milestone 11a, decided 2026-12-01): up to 5 active labelled
 * links per candidate, expiring after 7, 30 (default) or 90 days or never. The public page shows
 * verified skills only, each with its level, medal, outdated marker and the month it was last
 * verified: no score, no name, nothing else. Pure, so the rules are tested.
 */
export const PASSPORT_LINK_MAX_ACTIVE = 5;
export const PASSPORT_LINK_LABEL_MAX = 60;
export const PASSPORT_LINK_EXPIRY_DAYS = [7, 30, 90] as const;
export type PassportLinkExpiryDays = (typeof PASSPORT_LINK_EXPIRY_DAYS)[number];
export const PASSPORT_LINK_DEFAULT_EXPIRY_DAYS: PassportLinkExpiryDays = 30;

/** The expiry for a link created at `now`, or null for a link that never expires. */
export function passportLinkExpiry(now: Date, days: PassportLinkExpiryDays | null): Date | null {
  return days === null ? null : new Date(now.getTime() + days * 86_400_000);
}

export type PassportLinkStatus = "active" | "expired" | "revoked";
export function passportLinkStatus(link: { expiresAt: Date | null; revokedAt: Date | null }, now: Date): PassportLinkStatus {
  if (link.revokedAt) return "revoked";
  return link.expiresAt && link.expiresAt <= now ? "expired" : "active";
}

export interface SharedSkill {
  name: string;
  level: DifficultyLevel;
  medal: SkillMedal | null;
  outdated: boolean;
  /** "2026-11": the month it was last verified, nothing finer. */
  lastVerifiedMonth: string;
}

/** What a share link shows: verified skills that reach a level, best level first. Skills without a level yet are left off. */
export function sharedSkills(verified: readonly { name: string; score: number; confidence: number; outdated: boolean; lastVerifiedAt: Date }[]): SharedSkill[] {
  const order: DifficultyLevel[] = ["EXPERT", "ADVANCED", "INTERMEDIATE", "BEGINNER"];
  return verified
    .flatMap((v) => {
      const level = verifiedSkillLevel(v.score, v.confidence);
      if (!level) return [];
      return [{ name: v.name, level, medal: skillMedal(v.score, v.confidence), outdated: v.outdated, lastVerifiedMonth: v.lastVerifiedAt.toISOString().slice(0, 7) }];
    })
    .sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.name.localeCompare(b.name));
}
