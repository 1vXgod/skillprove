import { DIFFICULTY_LEVELS, PASSPORT_LINK_DEFAULT_EXPIRY_DAYS, PASSPORT_LINK_LABEL_MAX, SKILL_MEDALS } from "@skillprove/shared";
import { z } from "zod";
import { msg, requiredText } from "./candidate";

// ---------------------------------------------------------------------------
// Shareable Skill Passport links (Milestone 11a, decided 2026-12-01).
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime({ offset: true });

/** A label is required (1 to 60 characters); expiry is 7, 30 or 90 days, or null for never. 30 days when left out. */
export const passportLinkCreateSchema = z.object({
  label: requiredText(PASSPORT_LINK_LABEL_MAX),
  expiresInDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()], msg("invalidChoice")).default(PASSPORT_LINK_DEFAULT_EXPIRY_DAYS),
});
export type PassportLinkCreateInput = z.input<typeof passportLinkCreateSchema>;

/** One of the candidate's links. Never the token. Revoked links are not listed. */
export const passportLinkSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  status: z.enum(["active", "expired"]),
  expiresAt: timestamp.nullable(),
  createdAt: timestamp,
  viewCount: z.number().int().min(0),
  lastViewedAt: timestamp.nullable(),
});
export type PassportLink = z.infer<typeof passportLinkSchema>;
export const passportLinkListSchema = z.object({ items: z.array(passportLinkSchema) });

/** Returned once, when a link is created: the only time the token exists outside the candidate's device. */
export const passportLinkCreatedSchema = z.object({ link: passportLinkSchema, token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export type PassportLinkCreated = z.infer<typeof passportLinkCreatedSchema>;

/** What the public page gets: verified skills with a level, and the link's dates. No score, no identity. */
export const sharedPassportSchema = z.object({
  skills: z.array(
    z.object({
      name: z.string(),
      level: z.enum(DIFFICULTY_LEVELS),
      medal: z.enum(SKILL_MEDALS).nullable(),
      outdated: z.boolean(),
      lastVerifiedMonth: z.string().regex(/^\d{4}-\d{2}$/),
    }),
  ),
  link: z.object({ createdAt: timestamp, expiresAt: timestamp.nullable() }),
});
export type SharedPassport = z.infer<typeof sharedPassportSchema>;
