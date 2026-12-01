"use client";

import { PROFILE_LANGUAGE_CODES } from "@skillprove/shared";
import { formatDate } from "@skillprove/shared/i18n";
import type { CandidateView } from "@skillprove/validation";
import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { EyeOffIcon } from "../icons";
import { Badge, Separator } from "../ui";

/** Only http(s) addresses become links; anything else is shown as text. */
const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  const url = safeUrl(href);
  if (!url) return <span className="break-all">{children}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline-offset-4 hover:underline">
      {children}
    </a>
  );
}

function Section({ title, hidden, empty, children }: { title: string; hidden?: boolean; empty?: boolean; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="type-h4 text-foreground">{title}</h3>
        {hidden && (
          <Badge>
            <EyeOffIcon size={14} />
            {t("applications.notShared")}
          </Badge>
        )}
      </div>
      {!hidden && empty && <p className="type-body-small text-muted-foreground">{t("profile.notAdded")}</p>}
      {!hidden && !empty && children}
    </section>
  );
}

function Item({ title, meta, children }: { title: string; meta?: string | null; children?: ReactNode }) {
  return (
    <li className="flex flex-col gap-0.5">
      <span className="type-label text-foreground">{title}</span>
      {meta && <span className="type-body-small text-muted-foreground">{meta}</span>}
      {children}
    </li>
  );
}

/**
 * Everything the candidate shared when applying, as recorded then and minus what they have hidden
 * since (the API applies both). Parts that are not shared say so rather than disappearing.
 */
export function ApplicantProfile({ view }: { view: CandidateView }) {
  const { t, locale } = useI18n();
  const month = (date: string | null) => (date ? formatDate(locale, new Date(date), "monthYear") : null);
  const span = (start: string | null, end: string | null, current = false) => [month(start), current ? t("common.present") : month(end)].filter(Boolean).join(" – ") || null;
  const joined = (...parts: (string | null | undefined)[]) => parts.filter((p): p is string => Boolean(p && p.trim())).join(" · ") || null;
  const languageName = (code: string) => {
    const known = PROFILE_LANGUAGE_CODES.find((c) => c === code);
    return known ? t(`languages.names.${known}`) : code;
  };
  const { availability } = view;

  const sections = [
    <Section key="basics" title={t("profile.basics")}>
      <div className="flex flex-col gap-1">
        {view.headline && <p className="type-body text-foreground">{view.headline}</p>}
        {view.biography && <p className="type-body whitespace-pre-line text-muted-foreground">{view.biography}</p>}
        {view.interests.length > 0 && (
          <p className="type-body-small text-muted-foreground">
            {t("profile.interests")}: {view.interests.join(", ")}
          </p>
        )}
      </div>
    </Section>,
    <Section key="availability" title={t("availability.title")}>
      <ul className="flex flex-col gap-1 type-body-small text-muted-foreground">
        <li className="type-label text-foreground">{t(`availability.statuses.${availability.status}`)}</li>
        {availability.workModes.length > 0 && <li>{`${t("availability.workModes")}: ${availability.workModes.map((m) => t(`workMode.${m}`)).join(", ")}`}</li>}
        {availability.employmentTypes.length > 0 && <li>{`${t("availability.employmentTypes")}: ${availability.employmentTypes.map((e) => t(`employmentType.${e}`)).join(", ")}`}</li>}
        {availability.availableFrom && <li>{`${t("availability.availableFrom")}: ${formatDate(locale, new Date(availability.availableFrom))}`}</li>}
      </ul>
    </Section>,
    <Section key="location" title={t("privacy.showLocation")} hidden={view.location === null}>
      {view.location && <p className="type-body text-foreground">{[view.location.city, t(`profile.countries.${view.location.countryCode as "XK"}`)].filter(Boolean).join(", ")}</p>}
    </Section>,
    <Section
      key="contact"
      title={t("profile.contact")}
      hidden={view.contact === null}
      empty={view.contact !== null && !Object.values(view.contact).some(Boolean)}
    >
      {view.contact && (
        <ul className="flex flex-col gap-1 type-body-small">
          {view.contact.email && (
            <li>
              {t("profile.contactEmail")}:{" "}
              <a href={`mailto:${view.contact.email}`} className="break-all text-accent underline-offset-4 hover:underline">
                {view.contact.email}
              </a>
            </li>
          )}
          {view.contact.phoneNumber && (
            <li>
              {t("profile.phoneNumber")}:{" "}
              <a href={`tel:${view.contact.phoneNumber.replace(/\s+/g, "")}`} className="text-accent underline-offset-4 hover:underline">
                {view.contact.phoneNumber}
              </a>
            </li>
          )}
          {(["linkedinUrl", "githubUrl", "websiteUrl"] as const).map((key) =>
            view.contact?.[key] ? (
              <li key={key}>
                {t(`profile.${key}`)}: <ExternalLink href={view.contact[key] ?? ""}>{view.contact[key]}</ExternalLink>
              </li>
            ) : null,
          )}
        </ul>
      )}
    </Section>,
    <Section key="experiences" title={t("experiences.title")} hidden={view.experiences === null} empty={view.experiences?.length === 0}>
      <ul className="flex flex-col gap-3">
        {view.experiences?.map((e) => (
          <Item key={e.id} title={`${e.title} · ${e.companyName}`} meta={joined(span(e.startDate, e.endDate, e.isCurrent), e.employmentType && t(`employmentType.${e.employmentType}`), e.location)}>
            {e.description && <p className="type-body-small whitespace-pre-line text-muted-foreground">{e.description}</p>}
          </Item>
        ))}
      </ul>
    </Section>,
    <Section key="education" title={t("education.title")} hidden={view.education === null} empty={view.education?.length === 0}>
      <ul className="flex flex-col gap-3">
        {view.education?.map((e) => (
          <Item key={e.id} title={e.institution} meta={joined(e.degree, e.fieldOfStudy, span(e.startDate, e.endDate))}>
            {e.description && <p className="type-body-small whitespace-pre-line text-muted-foreground">{e.description}</p>}
          </Item>
        ))}
      </ul>
    </Section>,
    <Section key="certificates" title={t("certificates.title")} hidden={view.certificates === null} empty={view.certificates?.length === 0}>
      <ul className="flex flex-col gap-3">
        {view.certificates?.map((c) => (
          <Item key={c.id} title={c.name} meta={joined(c.issuer, month(c.issuedOn), c.credentialId)}>
            {c.credentialUrl && (
              <span className="type-body-small">
                <ExternalLink href={c.credentialUrl}>{c.credentialUrl}</ExternalLink>
              </span>
            )}
          </Item>
        ))}
      </ul>
    </Section>,
    <Section key="portfolio" title={t("portfolio.title")} empty={view.portfolio.length === 0}>
      <ul className="flex flex-col gap-3">
        {view.portfolio.map((p) => (
          <Item key={p.id} title={p.title} meta={joined(p.technologies.join(", "), month(p.completedOn))}>
            {p.description && <p className="type-body-small whitespace-pre-line text-muted-foreground">{p.description}</p>}
            {[p.projectUrl, p.repositoryUrl].filter((u): u is string => Boolean(u)).map((u) => (
              <span key={u} className="type-body-small">
                <ExternalLink href={u}>{u}</ExternalLink>
              </span>
            ))}
          </Item>
        ))}
      </ul>
    </Section>,
    <Section key="languages" title={t("languages.title")} empty={view.languages.length === 0}>
      <p className="type-body-small text-foreground">{view.languages.map((l) => `${languageName(l.languageCode)} · ${t(`languages.levels.${l.proficiency}`)}`).join(", ")}</p>
    </Section>,
    <Section key="selfReported" title={t("passport.selfReportedTitle")} empty={view.selfReportedSkills.length === 0}>
      <p className="type-body-small text-foreground">{view.selfReportedSkills.map((s) => `${s.skill.name} · ${t(`passport.levels.${s.level}`)}`).join(", ")}</p>
    </Section>,
    <Section key="verified" title={t("passport.verifiedTitle")} hidden={view.verifiedSkills === null} empty={view.verifiedSkills?.length === 0}>
      <p className="type-body-small text-foreground">{view.verifiedSkills?.map((v) => t("applicants.verifiedScore", { name: v.skill.name, score: Math.round(v.score) })).join(", ")}</p>
    </Section>,
  ];

  return (
    // The card already pads its content, so the first and last sections give up their outer padding.
    <div className="-my-4 flex flex-col">
      {sections.map((section, index) => (
        <div key={section.key}>
          {index > 0 && <Separator />}
          {section}
        </div>
      ))}
    </div>
  );
}
