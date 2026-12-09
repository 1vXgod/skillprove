"use client";

import { AVAILABILITY_STATUSES, DISCOVERY_MAX_SKILL_FILTERS, DISCOVERY_PAGE_SIZE_DEFAULT, EMPLOYMENT_TYPES, WORK_MODES } from "@skillprove/shared";
import type { DiscoveredCandidate } from "@skillprove/validation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import { activeFilterCount, EMPTY_FILTERS, filtersToParams, parseFilters, toClientFilters, type DiscoverFilters } from "../../lib/discovery-filters";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { CloseIcon, MapPinIcon, SearchIcon } from "../icons";
import { Alert, Avatar, Badge, Button, Card, CardContent, Checkbox, Dialog, EmptyState, Input, Pagination, Skeleton, Switch } from "../ui";
import { CandidateSkills, CandidateTabs, FitMeter, JobSelect, ReadError, SaveButton, ScreenSkeleton, useRecruiting, useSaveCandidate } from "./shared";

/**
 * Discover (Milestone 12, slice 5): discoverable candidates as this verified company sees them,
 * narrowed by filters and ranked by live fit for one of its jobs if one is chosen. Filters live in
 * the address. Fit is a guide: it never hides anyone. Saving is private.
 */
export function DiscoverCandidates() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { companyId, blocked } = useRecruiting();
  const filters = parseFilters(new URLSearchParams(params.toString()));
  const query = filtersToParams(filters).toString();
  const list = useQuery({
    queryKey: queryKeys.discovery(companyId, query, locale),
    queryFn: () => client.discoverCandidates(companyId, toClientFilters(filters, DISCOVERY_PAGE_SIZE_DEFAULT)),
    enabled: blocked === null,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const save = useSaveCandidate(companyId);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const go = (next: DiscoverFilters) => {
    const search = filtersToParams(next).toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };
  // Any change of filters starts again from the first page.
  const apply = (next: DiscoverFilters) => go({ ...next, jobId: filters.jobId, page: 1 });
  const clear = () => go({ ...EMPTY_FILTERS, jobId: filters.jobId });
  const count = activeFilterCount(filters);

  if (blocked) {
    return (
      <div className="flex flex-col gap-5">
        <CandidateTabs current="discover" />
        {blocked}
      </div>
    );
  }

  const data = list.data;
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-5">
      <CandidateTabs current="discover" />
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* Wide screens: the filters beside the results. Phones and tablets: behind a button. */}
        <aside className="hidden lg:block" aria-label={t("discovery.filters.title")}>
          <Card className="sticky top-20">
            <CardContent>
              <FilterForm key={query} initial={filters} onApply={apply} onClear={clear} />
            </CardContent>
          </Card>
        </aside>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <JobSelect companyId={companyId} value={filters.jobId} onChange={(jobId) => go({ ...filters, jobId, page: 1 })} noneLabel={t("discovery.noJob")} />
            <Button variant="outline" className="lg:hidden" icon={<SearchIcon size={16} />} onClick={() => setFiltersOpen(true)}>
              {count > 0 ? t("discovery.filters.openCount", { count }) : t("discovery.filters.open")}
            </Button>
          </div>
          {count > 0 && <ActiveFilters filters={filters} onChange={(next) => go({ ...next, page: 1 })} onClear={clear} />}
          <Alert tone="info">{t("discovery.advisory")}</Alert>

          {list.isPending ? (
            <ScreenSkeleton label={t("discovery.loading")} />
          ) : list.isError ? (
            <ReadError error={list.error} onRetry={() => void list.refetch()} />
          ) : data && data.items.length === 0 ? (
            <Card>
              <CardContent>
                <EmptyState
                  icon={<SearchIcon size={20} />}
                  title={t(count > 0 ? "discovery.emptyFiltered" : "discovery.empty")}
                  description={t(count > 0 ? "discovery.emptyFilteredBody" : "discovery.emptyBody")}
                  action={
                    count > 0 ? (
                      <Button variant="outline" size="sm" onClick={clear}>
                        {t("discovery.filters.clear")}
                      </Button>
                    ) : undefined
                  }
                />
              </CardContent>
            </Card>
          ) : data ? (
            <>
              <p className="type-body-small text-muted-foreground" aria-live="polite">
                {t(filters.jobId ? "discovery.countRanked" : "discovery.count", { total: data.total })}
              </p>
              {data.truncated && <Alert tone="info">{t("discovery.truncated", { total: data.total })}</Alert>}
              {save.isError && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
              <ul className={cn("flex flex-col gap-3", list.isFetching && "opacity-70")}>
                {data.items.map((candidate) => (
                  <li key={candidate.id}>
                    <CandidateCard
                      candidate={candidate}
                      jobId={filters.jobId}
                      savePending={save.isPending && save.variables?.profileId === candidate.id}
                      onToggleSave={() => save.mutate({ profileId: candidate.id, save: !candidate.saved })}
                    />
                  </li>
                ))}
              </ul>
              {pageCount > 1 && <Pagination page={filters.page} pageCount={pageCount} onPageChange={(page) => go({ ...filters, page })} />}
            </>
          ) : null}
        </div>
      </div>

      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title={t("discovery.filters.title")} fullScreenOnPhone className="lg:hidden">
        <FilterForm
          key={`${query}-${filtersOpen}`}
          initial={filters}
          onApply={(next) => {
            setFiltersOpen(false);
            apply(next);
          }}
          onClear={() => {
            setFiltersOpen(false);
            clear();
          }}
        />
      </Dialog>
    </div>
  );
}

/** One candidate in a list: the summary the company may see, the fit when a job is chosen, and save. */
export function CandidateCard({
  candidate,
  jobId,
  savePending,
  onToggleSave,
  footer,
}: {
  candidate: DiscoveredCandidate;
  jobId: string | null;
  savePending: boolean;
  onToggleSave: () => void;
  footer?: ReactNode;
}) {
  const { t } = useI18n();
  const href = `/candidates/${encodeURIComponent(candidate.id)}${jobId ? `?job=${encodeURIComponent(jobId)}` : ""}`;
  const place = candidate.location ? [candidate.location.city, t(`profile.countries.${candidate.location.countryCode as "XK"}`)].filter(Boolean).join(", ") : null;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Avatar name={candidate.fullName} />
            <div className="flex min-w-0 flex-col gap-1">
              <Link href={href} className="type-h4 break-words text-foreground underline-offset-4 hover:underline">
                {candidate.fullName}
              </Link>
              {candidate.headline && <p className="type-body-small break-words text-muted-foreground">{candidate.headline}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={candidate.availability.status === "ACTIVELY_LOOKING" ? "success" : "neutral"}>{t(`availability.statuses.${candidate.availability.status}`)}</Badge>
                {place && (
                  <span className="inline-flex items-center gap-1 type-caption text-muted-foreground">
                    <MapPinIcon size={14} />
                    {place}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-3 sm:flex-col sm:items-end">
            {candidate.fit && <FitMeter fit={candidate.fit.fit} />}
            <SaveButton saved={candidate.saved} name={candidate.fullName} pending={savePending} onToggle={onToggleSave} />
          </div>
        </div>
        <CandidateSkills verified={candidate.verifiedSkills} selfReported={candidate.selfReportedSkills} limit={6} />
        {footer}
      </CardContent>
    </Card>
  );
}

/** The chosen filters as removable chips, above the results. */
function ActiveFilters({ filters, onChange, onClear }: { filters: DiscoverFilters; onChange: (next: DiscoverFilters) => void; onClear: () => void }) {
  const { t } = useI18n();
  const chips = [
    ...filters.skills.map((s) => ({ key: `skill-${s.id}`, label: s.name, remove: () => onChange({ ...filters, skills: filters.skills.filter((o) => o.id !== s.id) }) })),
    ...(filters.verifiedOnly ? [{ key: "verified", label: t("discovery.filters.verifiedOnly"), remove: () => onChange({ ...filters, verifiedOnly: false }) }] : []),
    ...(filters.city.trim() ? [{ key: "city", label: filters.city, remove: () => onChange({ ...filters, city: "" }) }] : []),
    ...filters.workModes.map((m) => ({ key: `mode-${m}`, label: t(`workMode.${m}`), remove: () => onChange({ ...filters, workModes: filters.workModes.filter((o) => o !== m) }) })),
    ...filters.employmentTypes.map((e) => ({ key: `type-${e}`, label: t(`employmentType.${e}`), remove: () => onChange({ ...filters, employmentTypes: filters.employmentTypes.filter((o) => o !== e) }) })),
    ...filters.availabilityStatuses.map((a) => ({ key: `av-${a}`, label: t(`availability.statuses.${a}`), remove: () => onChange({ ...filters, availabilityStatuses: filters.availabilityStatuses.filter((o) => o !== a) }) })),
  ];
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label={t("discovery.filters.active")}>
      {chips.map((chip) => (
        <li key={chip.key}>
          <button
            type="button"
            onClick={chip.remove}
            aria-label={t("discovery.filters.remove", { name: chip.label })}
            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border bg-surface px-3 type-label text-foreground hover:border-primary/50"
          >
            {chip.label}
            <CloseIcon size={14} />
          </button>
        </li>
      ))}
      <li>
        <Button variant="link" size="sm" onClick={onClear}>
          {t("discovery.filters.clear")}
        </Button>
      </li>
    </ul>
  );
}

/** The filters as a form with Apply, so typing a city does not search on every key. */
function FilterForm({ initial, onApply, onClear }: { initial: DiscoverFilters; onApply: (filters: DiscoverFilters) => void; onClear: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(initial);
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft);
      }}
    >
      <SkillFilter value={draft.skills} onChange={(skills) => setDraft({ ...draft, skills })} />
      <Switch label={t("discovery.filters.verifiedOnly")} description={t("discovery.filters.verifiedOnlyHelp")} checked={draft.verifiedOnly} onChange={(e) => setDraft({ ...draft, verifiedOnly: e.target.checked })} />
      <Input label={t("discovery.filters.city")} value={draft.city} maxLength={100} onChange={(e) => setDraft({ ...draft, city: e.target.value })} />
      <CheckGroup legend={t("availability.workModes")} values={WORK_MODES} chosen={draft.workModes} label={(v) => t(`workMode.${v}`)} onToggle={(v) => setDraft({ ...draft, workModes: toggle(draft.workModes, v) })} />
      <CheckGroup legend={t("availability.employmentTypes")} values={EMPLOYMENT_TYPES} chosen={draft.employmentTypes} label={(v) => t(`employmentType.${v}`)} onToggle={(v) => setDraft({ ...draft, employmentTypes: toggle(draft.employmentTypes, v) })} />
      <CheckGroup
        legend={t("availability.title")}
        values={AVAILABILITY_STATUSES}
        chosen={draft.availabilityStatuses}
        label={(v) => t(`availability.statuses.${v}`)}
        onToggle={(v) => setDraft({ ...draft, availabilityStatuses: toggle(draft.availabilityStatuses, v) })}
      />
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button type="button" variant="outline" onClick={onClear}>
          {t("discovery.filters.clear")}
        </Button>
        <Button type="submit">{t("discovery.filters.apply")}</Button>
      </div>
    </form>
  );
}

function CheckGroup<T extends string>({ legend, values, chosen, label, onToggle }: { legend: string; values: readonly T[]; chosen: T[]; label: (value: T) => string; onToggle: (value: T) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 type-label text-foreground">{legend}</legend>
      {values.map((value) => (
        <Checkbox key={value} label={label(value)} checked={chosen.includes(value)} onChange={() => onToggle(value)} />
      ))}
    </fieldset>
  );
}

/** Skills from the catalogue: search, then add; chosen ones are chips that can be removed. */
function SkillFilter({ value, onChange }: { value: { id: string; name: string }[]; onChange: (skills: { id: string; name: string }[]) => void }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const [text, setText] = useState("");
  const search = useDeferredValue(text.trim());
  const results = useQuery({ queryKey: queryKeys.skillSearch(locale, search), queryFn: () => client.searchSkills({ q: search, limit: 8 }), enabled: search.length > 0, retry: false });
  const chosen = new Set(value.map((s) => s.id));
  const full = value.length >= DISCOVERY_MAX_SKILL_FILTERS;
  const options = (results.data?.items ?? []).filter((s) => !chosen.has(s.id));
  return (
    <div className="flex flex-col gap-2">
      <Input label={t("discovery.filters.skills")} type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" disabled={full} helperText={full ? t("discovery.filters.skillsFull", { max: DISCOVERY_MAX_SKILL_FILTERS }) : undefined} />
      {search.length > 0 &&
        (results.isPending ? (
          <Skeleton className="h-9 w-full" />
        ) : options.length === 0 ? (
          <p className="type-body-small text-muted-foreground">{t("jobs.skills.searchEmpty")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {options.map((skill) => (
              <li key={skill.id}>
                <Button type="button" size="sm" variant="outline" disabled={full} aria-label={t("discovery.filters.addSkill", { name: skill.name })} onClick={() => onChange([...value, { id: skill.id, name: skill.name }])}>
                  + {skill.name}
                </Button>
              </li>
            ))}
          </ul>
        ))}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t("discovery.filters.chosenSkills")}>
          {value.map((skill) => (
            <li key={skill.id}>
              <button
                type="button"
                onClick={() => onChange(value.filter((s) => s.id !== skill.id))}
                aria-label={t("discovery.filters.remove", { name: skill.name })}
                className="inline-flex min-h-9 items-center gap-1 rounded-full bg-primary px-3 type-label text-primary-foreground"
              >
                {skill.name}
                <CloseIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
