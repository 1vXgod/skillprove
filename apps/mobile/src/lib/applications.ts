import { PROFILE_LANGUAGE_CODES, type CandidateApplicationStatus } from "@skillprove/shared";
import { formatDate, type Locale, type Translate } from "@skillprove/shared/i18n";
import type { CandidateView, MyApplication } from "@skillprove/validation";
import type { Tone } from "../components/ui";

/**
 * One part of what a company will see. `items` is null when the candidate's settings keep the part
 * from companies ("Not shared"), and empty when it is shared but nothing was added.
 */
export interface SharedSection {
  key: string;
  title: string;
  items: string[] | null;
}

const joined = (...parts: (string | null | undefined)[]) => parts.filter((part): part is string => Boolean(part && part.trim())).join(" · ");

/** "jan 2022", from an ISO date. */
const month = (locale: Locale, date: string | null) => (date ? formatDate(locale, new Date(date), "monthYear") : null);

function span(t: Translate, locale: Locale, start: string | null, end: string | null, current = false): string | null {
  const from = month(locale, start);
  const to = current ? t("common.present") : month(locale, end);
  if (!from && !to) return null;
  return [from, to].filter(Boolean).join(" – ");
}

/**
 * Every item of the candidate view, as the company will see it before the candidate applies
 * (decided 2026-11-30: the preview lists exactly what is shared). Nothing is summarised away.
 */
export function sharedProfileSections(t: Translate, locale: Locale, view: CandidateView): SharedSection[] {
  const languageName = (code: string) => {
    const known = PROFILE_LANGUAGE_CODES.find((c) => c === code);
    return known ? t(`languages.names.${known}`) : code;
  };
  const country = (code: string) => t(`profile.countries.${code as "XK"}`);
  return [
    {
      key: "basics",
      title: t("profile.basics"),
      items: [
        view.fullName,
        view.headline,
        view.biography,
        view.interests.length > 0 ? `${t("profile.interests")}: ${view.interests.join(", ")}` : null,
      ].filter((item): item is string => Boolean(item)),
    },
    {
      key: "availability",
      title: t("availability.title"),
      items: [
        t(`availability.statuses.${view.availability.status}`),
        view.availability.workModes.length > 0 ? `${t("availability.workModes")}: ${view.availability.workModes.map((m) => t(`workMode.${m}`)).join(", ")}` : null,
        view.availability.employmentTypes.length > 0 ? `${t("availability.employmentTypes")}: ${view.availability.employmentTypes.map((e) => t(`employmentType.${e}`)).join(", ")}` : null,
        view.availability.availableFrom ? `${t("availability.availableFrom")}: ${formatDate(locale, new Date(view.availability.availableFrom))}` : null,
      ].filter((item): item is string => Boolean(item)),
    },
    {
      key: "location",
      title: t("privacy.showLocation"),
      items: view.location ? [[view.location.city, country(view.location.countryCode)].filter(Boolean).join(", ")] : null,
    },
    {
      key: "contact",
      title: t("profile.contact"),
      items: view.contact
        ? [
            view.contact.email && `${t("profile.contactEmail")}: ${view.contact.email}`,
            view.contact.phoneNumber && `${t("profile.phoneNumber")}: ${view.contact.phoneNumber}`,
            view.contact.linkedinUrl && `${t("profile.linkedinUrl")}: ${view.contact.linkedinUrl}`,
            view.contact.githubUrl && `${t("profile.githubUrl")}: ${view.contact.githubUrl}`,
            view.contact.websiteUrl && `${t("profile.websiteUrl")}: ${view.contact.websiteUrl}`,
          ].filter((item): item is string => Boolean(item))
        : null,
    },
    {
      key: "experiences",
      title: t("experiences.title"),
      items: view.experiences?.map((e) => joined(e.title, e.companyName, span(t, locale, e.startDate, e.endDate, e.isCurrent))) ?? null,
    },
    {
      key: "education",
      title: t("education.title"),
      items: view.education?.map((e) => joined(e.institution, e.degree, e.fieldOfStudy, span(t, locale, e.startDate, e.endDate))) ?? null,
    },
    {
      key: "certificates",
      title: t("certificates.title"),
      items: view.certificates?.map((c) => joined(c.name, c.issuer, month(locale, c.issuedOn))) ?? null,
    },
    { key: "portfolio", title: t("portfolio.title"), items: view.portfolio.map((p) => joined(p.title, p.technologies.join(", "))) },
    { key: "languages", title: t("languages.title"), items: view.languages.map((l) => `${languageName(l.languageCode)} · ${t(`languages.levels.${l.proficiency}`)}`) },
    { key: "selfReported", title: t("passport.selfReportedTitle"), items: view.selfReportedSkills.map((s) => `${s.skill.name} · ${t(`passport.levels.${s.level}`)}`) },
    { key: "verified", title: t("passport.verifiedTitle"), items: view.verifiedSkills?.map((v) => `${v.skill.name} · ${Math.round(v.score)}`) ?? null },
  ];
}

export const APPLICATION_STATUS_TONE: Record<CandidateApplicationStatus, Tone> = {
  SUBMITTED: "info",
  SHORTLISTED: "success",
  DECLINED: "neutral",
  WITHDRAWN: "neutral",
};

/** What has happened to an application so far, oldest first, each with its date. */
export function applicationTimeline(t: Translate, locale: Locale, application: Pick<MyApplication, "createdAt" | "shortlistedAt" | "declinedAt" | "withdrawnAt">): string[] {
  const at = (date: string) => formatDate(locale, new Date(date));
  return [
    t("applications.appliedOn", { date: at(application.createdAt) }),
    application.shortlistedAt && t("applications.shortlistedOn", { date: at(application.shortlistedAt) }),
    application.declinedAt && t("applications.declinedOn", { date: at(application.declinedAt) }),
    application.withdrawnAt && t("applications.withdrawnOn", { date: at(application.withdrawnAt) }),
  ].filter((line): line is string => Boolean(line));
}
