"use client";

import { DIFFICULTY_LEVELS, JOB_LIMITS, type DifficultyLevel } from "@skillprove/shared";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { TrashIcon } from "../icons";
import { Alert, Button, IconButton, Input, Select, Skeleton, Switch } from "../ui";

export interface JobSkillValue {
  skillId: string;
  name: string;
  /** From the catalogue search; skills loaded with a saved job have none. */
  category?: string;
  isRequired: boolean;
  minimumLevel: DifficultyLevel;
}

/**
 * The job's skills: search the catalogue (with each skill's category), then set each one required
 * or optional and its minimum level. Fit uses exactly these, so the help says so.
 */
export function JobSkillPicker({ value, onChange, disabled, error }: { value: JobSkillValue[]; onChange: (skills: JobSkillValue[]) => void; disabled: boolean; error?: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const [query, setQuery] = useState("");
  const search = useDeferredValue(query.trim());
  const results = useQuery({
    queryKey: queryKeys.skillSearch(locale, search),
    queryFn: () => client.searchSkills({ q: search, limit: 12 }),
    enabled: !disabled,
    retry: false,
  });
  const chosen = new Set(value.map((s) => s.skillId));
  const options = (results.data?.items ?? []).filter((s) => !chosen.has(s.id));
  const full = value.length >= JOB_LIMITS.skillsMax;
  const update = (skillId: string, change: Partial<JobSkillValue>) => onChange(value.map((s) => (s.skillId === skillId ? { ...s, ...change } : s)));
  const levels = DIFFICULTY_LEVELS.map((level) => ({ value: level, label: t(`passport.levels.${level}`) }));

  return (
    <div className="flex flex-col gap-4">
      {error && <Alert tone="error">{error}</Alert>}
      {value.length === 0 ? (
        <p className="type-body-small text-muted-foreground">{t("jobs.skills.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border" data-testid="job-skills">
          {value.map((skill) => (
            <li key={skill.skillId} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="type-label break-words text-foreground">{skill.name}</span>
                {skill.category && <span className="type-caption text-muted-foreground">{skill.category}</span>}
              </div>
              {/* Phones: the switch on its own line, then the level and remove. Wider: one row. */}
              <div className="grid w-full grid-cols-[1fr_auto] items-end gap-3 sm:flex sm:w-auto">
                <Switch
                  className="col-span-2 shrink-0 sm:col-span-1 sm:mb-2"
                  label={t("jobs.skills.required")}
                  aria-label={t("jobs.skills.requiredFor", { name: skill.name })}
                  checked={skill.isRequired}
                  disabled={disabled}
                  onChange={(e) => update(skill.skillId, { isRequired: e.target.checked })}
                />
                <Select
                  className="min-w-0 sm:w-40"
                  label={t("jobs.skills.minimumLevel")}
                  aria-label={t("jobs.skills.minimumLevelFor", { name: skill.name })}
                  value={skill.minimumLevel}
                  disabled={disabled}
                  onChange={(e) => update(skill.skillId, { minimumLevel: e.target.value as DifficultyLevel })}
                  options={levels}
                />
                {!disabled && (
                  <IconButton
                    label={t("jobs.skills.remove", { name: skill.name })}
                    icon={<TrashIcon size={16} />}
                    onClick={() => onChange(value.filter((s) => s.skillId !== skill.skillId))}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {!disabled && (
        <>
          <div className="flex flex-col gap-1">
            <Input label={t("jobs.skills.search")} type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" disabled={full} />
            <p className="type-caption text-muted-foreground">{t("jobs.skills.count", { count: value.length, max: JOB_LIMITS.skillsMax })}</p>
          </div>
          {results.isPending ? (
            <Skeleton className="h-10 w-full" />
          ) : results.isError ? (
            <Alert tone="error">{errorMessage(t, results.error)}</Alert>
          ) : options.length === 0 ? (
            <p className="type-body-small text-muted-foreground">{t("jobs.skills.searchEmpty")}</p>
          ) : (
            <ul className="flex flex-wrap gap-2" data-testid="skill-results">
              {options.map((skill) => (
                <li key={skill.id}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={full}
                    aria-label={t("jobs.skills.add", { name: skill.name })}
                    onClick={() => onChange([...value, { skillId: skill.id, name: skill.name, category: skill.category, isRequired: true, minimumLevel: "INTERMEDIATE" }])}
                  >
                    + {skill.name}
                    <span className="type-caption text-muted-foreground">{skill.category}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
