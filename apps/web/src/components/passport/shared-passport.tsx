"use client";

import { ApiClientError, createApiClient } from "@skillprove/api-client";
import { formatDate } from "@skillprove/shared/i18n";
import type { SharedPassport as SharedPassportData } from "@skillprove/validation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { apiBaseUrl } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { LanguageMenu, ThemeMenu } from "../shell/preference-menus";
import { Alert, Badge, Button, Card, CardContent, EmptyState, Logo, Skeleton } from "../ui";
import { SuccessIcon, WarningIcon } from "../icons";
import { MedalFor } from "./medal";

/*
 * SECURITY: the URL fragment (`#…`) on this page IS the share token, a secret. Browsers never send
 * the fragment to a server, which keeps it out of every access log; it must stay that way. Never
 * send `location.hash`, `location.href` or the token to analytics, error reporting, logging or any
 * third party, never put it in a query string or path, and never log it. It travels only in the
 * X-Passport-Token header to our own API.
 */
const readFragment = () => (typeof window === "undefined" ? "" : decodeURIComponent(window.location.hash.slice(1)));
const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/**
 * A shared Skill Passport (Milestone 11a, slice 5): public, no sign-in, verified skills with a
 * level only, never a score or who it belongs to. Bad links (missing, unknown, revoked, expired)
 * all get one clear message.
 */
export function SharedPassport() {
  const { t, locale } = useI18n();
  const token = useSyncExternalStore(subscribe, readFragment, () => "");
  // No session: the share token is the only credential, sent in its header.
  const client = useMemo(() => createApiClient({ baseUrl: apiBaseUrl, locale }), [locale]);
  const passport = useQuery({
    // The token is part of the cache key in memory only; it is never written anywhere.
    queryKey: ["shared-passport", token, locale],
    queryFn: () => client.getSharedPassport(token),
    enabled: token !== "",
    retry: false,
  });

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border/60 bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[var(--sp-header-height)] w-full max-w-3xl items-center gap-2 px-4 sm:px-6">
          <Link href="/" className="flex items-center rounded-md">
            <Logo size="sm" />
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <LanguageMenu />
            <ThemeMenu />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
        {token === "" ? (
          <BadLink />
        ) : passport.isPending ? (
          <div aria-busy="true" aria-label={t("common.loading")} className="flex flex-col gap-3">
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : passport.isError ? (
          passport.error instanceof ApiClientError && passport.error.code === "NOT_FOUND" ? (
            <BadLink />
          ) : passport.error instanceof ApiClientError && passport.error.code === "RATE_LIMITED" ? (
            <Alert tone="warning" title={t("sharedPassport.rateLimitedTitle")}>
              {t("sharedPassport.rateLimitedBody")}
            </Alert>
          ) : (
            <Alert tone="error" title={t("errors.loadFailed")}>
              <div className="flex flex-col items-start gap-2">
                <Button size="sm" variant="outline" onClick={() => void passport.refetch()}>
                  {t("common.tryAgain")}
                </Button>
              </div>
            </Alert>
          )
        ) : (
          <PassportBody data={passport.data} />
        )}
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-4 py-6 type-body-small text-muted-foreground sm:px-6">
          <p>{t("sharedPassport.sharedNote")}</p>
          <Link href="/" className="self-start text-accent underline-offset-4 hover:underline">
            {t("sharedPassport.about")}
          </Link>
        </div>
      </footer>
    </div>
  );
}

function BadLink() {
  const { t } = useI18n();
  return (
    <Card>
      <CardContent>
        <EmptyState icon={<WarningIcon size={20} />} title={t("sharedPassport.badLinkTitle")} description={t("sharedPassport.badLinkBody")} />
      </CardContent>
    </Card>
  );
}

function PassportBody({ data }: { data: SharedPassportData }) {
  const { t, locale } = useI18n();
  const month = (value: string) => formatDate(locale, new Date(`${value}-15T12:00:00Z`), "monthYear");
  const anyOutdated = data.skills.some((s) => s.outdated);
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="type-h1 text-foreground">{t("sharedPassport.title")}</h1>
        <p className="type-body text-muted-foreground">{t("sharedPassport.intro")}</p>
      </div>

      {data.skills.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState icon={<SuccessIcon size={20} />} title={t("sharedPassport.empty")} />
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.skills.map((skill) => (
            <li key={skill.name}>
              <Card>
                <CardContent className="flex items-center gap-4">
                  <span className="shrink-0">{skill.medal ? <MedalFor medal={skill.medal} outdated={skill.outdated} /> : <SuccessIcon size={28} className="text-success" />}</span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="type-h4 break-words text-foreground">{skill.name}</h2>
                      {skill.outdated && <Badge tone="warning">{t("sharedPassport.outdated")}</Badge>}
                    </div>
                    <p className="type-body-small text-foreground">{t("sharedPassport.level", { level: t(`passport.levels.${skill.level}`) })}</p>
                    <p className="type-caption text-muted-foreground">{t("sharedPassport.lastVerified", { month: month(skill.lastVerifiedMonth) })}</p>
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {anyOutdated && <p className="type-body-small text-muted-foreground">{t("sharedPassport.outdatedNote")}</p>}
      <p className="type-body-small text-muted-foreground">
        {data.link.expiresAt ? t("sharedPassport.validUntil", { date: formatDate(locale, new Date(data.link.expiresAt)) }) : t("sharedPassport.noExpiry")}
      </p>
    </>
  );
}
