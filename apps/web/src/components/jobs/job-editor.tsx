"use client";

import { EMPLOYMENT_TYPES, JOB_LANGUAGES, JOB_LIMITS, jobPublishIssues, PAY_PERIODS, PROFILE_COUNTRY_CODES, SALARY_CURRENCIES, WORK_MODES } from "@skillprove/shared";
import { jobPostInputSchema, jobPostUpdateSchema, type JobPost } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useCompany } from "../../lib/company";
import { useI18n } from "../../lib/i18n";
import { errorMessage, queryKeys, useApiClient } from "../../lib/use-api";
import { LoadError } from "../assessments/assessment-list";
import { hasFieldErrors, orNull, useSchemaForm } from "../company/shared";
import { ArchiveIcon, BriefcaseIcon, CheckIcon, ChevronLeftIcon, CloseIcon } from "../icons";
import { Alert, AlertDialog, Button, Card, CardContent, CardHeader, EmptyState, IconTile, Input, Select, Skeleton, Textarea } from "../ui";
import { JobSkillPicker, type JobSkillValue } from "./job-skill-picker";
import { JOB_STATUS_TILE, JobStatusBadge, VerificationNotice } from "./shared";

/** A new job: the same form, saved as a draft. Owners, admins and recruiters only. */
export function NewJob() {
  const { t } = useI18n();
  const company = useCompany();
  if (company.query.isPending) return <EditorSkeleton label={t("common.loading")} />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) return <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} />;
  if (!company.canAuthorJobs) return <Alert tone="info">{t("jobs.noPermission")}</Alert>;
  return <JobWorkspace key={company.current.companyId} companyId={company.current.companyId} job={null} notice={null} onNotice={() => undefined} />;
}

/** One job: its status, the publish checklist, publish and close, and the form. */
export function JobEditor({ jobId }: { jobId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const company = useCompany();
  const companyId = company.companyId ?? "";
  const job = useQuery({ queryKey: queryKeys.companyJob(companyId, jobId, locale), queryFn: () => client.getCompanyJob(companyId, jobId), enabled: company.companyId !== null, retry: false });
  // Kept here, because the workspace starts afresh (keyed by version) after each change.
  const [notice, setNotice] = useState<{ version: string; text: string } | null>(null);

  if (company.query.isPending || (company.companyId !== null && job.isPending)) return <EditorSkeleton label={t("jobs.editor.loading")} />;
  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (!company.current) return <EmptyState icon={<BriefcaseIcon size={20} />} title={t("jobs.noCompany")} />;
  if (job.isError) {
    return (
      <div className="flex flex-col gap-5">
        <BackLink />
        <LoadError message={errorMessage(t, job.error)} onRetry={() => void job.refetch()} />
      </div>
    );
  }
  if (!job.data) return null;
  return (
    <JobWorkspace
      key={`${job.data.id}:${job.data.updatedAt}:${job.data.status}`}
      companyId={companyId}
      job={job.data}
      notice={notice?.version === job.data.updatedAt + job.data.status ? notice.text : null}
      onNotice={(updated, text) => setNotice({ version: updated.updatedAt + updated.status, text })}
    />
  );
}

type Values = Record<
  "title" | "description" | "workMode" | "city" | "countryCode" | "employmentType" | "language" | "salaryMin" | "salaryMax" | "salaryCurrency" | "salaryPeriod",
  string
>;

const valuesOf = (job: JobPost | null, locale: string): Values => ({
  title: job?.title ?? "",
  description: job?.description ?? "",
  // No default work arrangement: every job says remote or where (M9 decision).
  workMode: job?.workMode ?? "",
  city: job?.city ?? "",
  countryCode: job?.countryCode ?? "",
  employmentType: job?.employmentType ?? "",
  language: job?.language ?? locale,
  salaryMin: job?.salaryMin?.toString() ?? "",
  salaryMax: job?.salaryMax?.toString() ?? "",
  salaryCurrency: job?.salaryCurrency ?? "",
  salaryPeriod: job?.salaryPeriod ?? "",
});

const skillsOf = (job: JobPost | null): JobSkillValue[] =>
  (job?.skills ?? []).map((s) => ({ skillId: s.skillId, name: s.name, isRequired: s.isRequired, minimumLevel: s.minimumLevel }));

/** Digits only; anything else is sent as NaN so the shared schema names the field. */
const amount = (text: string) => (text.trim() === "" ? null : /^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/** The request body, before the shared schema checks it. Empty choices stay empty so it can say so. */
const inputOf = (v: Values, skills: JobSkillValue[]) => ({
  title: v.title,
  description: v.description,
  workMode: v.workMode,
  city: orNull(v.city),
  countryCode: v.countryCode || null,
  employmentType: v.employmentType,
  language: v.language,
  salaryMin: amount(v.salaryMin),
  salaryMax: amount(v.salaryMax),
  salaryCurrency: v.salaryCurrency || null,
  salaryPeriod: v.salaryPeriod || null,
  skills: skills.map(({ skillId, isRequired, minimumLevel }) => ({ skillId, isRequired, minimumLevel })),
});

function JobWorkspace({ companyId, job, notice, onNotice }: { companyId: string; job: JobPost | null; notice: string | null; onNotice: (job: JobPost, text: string) => void }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const company = useCompany();
  const initial = valuesOf(job, locale);
  const form = useSchemaForm(initial);
  const [skills, setSkills] = useState(() => skillsOf(job));
  const [confirm, setConfirm] = useState<"publish" | "close" | null>(null);

  const status = job?.status ?? "DRAFT";
  const editable = company.canAuthorJobs && status !== "CLOSED";
  const verification = company.current?.verificationStatus ?? "UNVERIFIED";
  const dirty = JSON.stringify(inputOf(form.values, skills)) !== JSON.stringify(inputOf(initial, skillsOf(job)));
  // The checklist reads the saved job, because Publish publishes what is stored.
  const issues = job && status === "DRAFT" ? jobPublishIssues(job, verification === "VERIFIED") : [];

  const stored = async (updated: JobPost, text: string) => {
    onNotice(updated, text);
    queryClient.setQueryData(queryKeys.companyJob(companyId, updated.id, locale), updated);
    await queryClient.invalidateQueries({ queryKey: queryKeys.companyJobs(companyId) });
  };
  const save = useMutation({
    mutationFn: async (input: ReturnType<typeof inputOf>) => {
      if (!job) return client.createJob(companyId, jobPostInputSchema.parse(input));
      return client.updateJob(companyId, job.id, jobPostUpdateSchema.parse({ ...input, expectedUpdatedAt: job.updatedAt }));
    },
    onSuccess: async (saved) => {
      if (job) return stored(saved, t("jobs.editor.saved"));
      await queryClient.invalidateQueries({ queryKey: queryKeys.companyJobs(companyId) });
      router.replace(`/jobs/${saved.id}`);
    },
  });
  const publish = useMutation({ mutationFn: () => client.publishJob(companyId, (job as JobPost).id), onSuccess: (updated) => stored(updated, t("jobs.editor.published")) });
  const close = useMutation({ mutationFn: () => client.closeJob(companyId, (job as JobPost).id), onSuccess: (updated) => stored(updated, t("jobs.editor.closedDone")) });
  const actionError = publish.error ?? close.error;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const input = inputOf(form.values, skills);
    const parsed = form.parse(job ? jobPostUpdateSchema : jobPostInputSchema, job ? { ...input, expectedUpdatedAt: job.updatedAt } : input);
    if (parsed) save.mutate(input);
  }

  const field = (key: keyof Values) => ({ ...form.text(key, save.error), disabled: !editable });
  const choose = (key: keyof Values) => ({ ...form.text(key, save.error), disabled: !editable, placeholder: t("jobs.fields.choose") });
  const tile = JOB_STATUS_TILE[status];

  return (
    <div className="flex flex-col gap-5" data-testid="job-editor" data-status={job ? status : "NEW"}>
      <BackLink />

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <IconTile icon={tile.icon} tone={tile.tone} />
            <div className="flex min-w-0 flex-col gap-2">
              <h2 className="break-words type-h2 text-foreground">{job?.title ?? t("jobs.editor.newTitle")}</h2>
              <div>
                <JobStatusBadge status={status} />
              </div>
            </div>
          </div>
          {job && company.canPublishJobs && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {status === "DRAFT" && (
                <Button variant="glow" disabled={issues.length > 0 || dirty} loading={publish.isPending} onClick={() => setConfirm("publish")}>
                  {t("jobs.editor.publish")}
                </Button>
              )}
              {(status === "DRAFT" || status === "OPEN" || status === "PAUSED") && (
                <Button variant="outline" loading={close.isPending} onClick={() => setConfirm("close")}>
                  <ArchiveIcon size={16} />
                  {t("jobs.editor.close")}
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {notice && <Alert tone="success">{notice}</Alert>}
      {actionError && <Alert tone="error">{errorMessage(t, actionError)}</Alert>}
      {status !== "CLOSED" && <VerificationNotice status={verification} />}
      {status === "PAUSED" && <Alert tone="info">{t("jobs.notice.paused")}</Alert>}
      {status === "OPEN" && editable && <Alert tone="info">{t("jobs.editor.liveNote")}</Alert>}
      {status === "CLOSED" && <Alert tone="info">{t("jobs.editor.closedNote")}</Alert>}
      {!company.canAuthorJobs && status !== "CLOSED" && <Alert tone="info">{t("jobs.editor.readOnly")}</Alert>}

      {job && status === "DRAFT" && (
        <Card>
          <CardHeader title={t("jobs.editor.checklistTitle")} headingLevel={3} />
          <CardContent className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2" data-testid="publish-checklist">
              {(["unverified", "required_skill", "location"] as const).map((key) => {
                const done = !issues.includes(key);
                return (
                  <li key={key} className="flex items-center gap-2 type-body-small text-foreground">
                    <span className={done ? "text-success" : "text-muted-foreground"}>{done ? <CheckIcon size={16} /> : <CloseIcon size={16} />}</span>
                    <span>{t(`jobs.editor.checklist.${key}`)}</span>
                    <span className="sr-only">{done ? t("jobs.editor.done") : t("jobs.editor.missing")}</span>
                  </li>
                );
              })}
            </ul>
            {dirty && editable && <p className="type-body-small text-muted-foreground">{t("jobs.editor.unsaved")}</p>}
            {!company.canPublishJobs && company.canAuthorJobs && <p className="type-body-small text-muted-foreground">{t("jobs.editor.recruiterNote")}</p>}
          </CardContent>
        </Card>
      )}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5" data-testid="job-form">
        {save.isError && !hasFieldErrors(save.error) && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}

        <Section title={t("jobs.editor.details")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input className="sm:col-span-2" label={t("jobs.fields.title")} required maxLength={JOB_LIMITS.titleMax} {...field("title")} />
            <Textarea className="sm:col-span-2" rows={8} label={t("jobs.fields.description")} required maxLength={JOB_LIMITS.descriptionMax} {...field("description")} />
            <Select label={t("jobs.fields.employmentType")} options={EMPLOYMENT_TYPES.map((v) => ({ value: v, label: t(`employmentType.${v}`) }))} {...choose("employmentType")} />
            <Select label={t("jobs.fields.language")} options={JOB_LANGUAGES.map((v) => ({ value: v, label: t(`assessments.language.${v}`) }))} {...field("language")} />
          </div>
        </Section>

        <Section title={t("jobs.editor.location")} description={t("jobs.editor.locationHelp")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label={t("jobs.fields.workMode")} options={WORK_MODES.map((v) => ({ value: v, label: t(`workMode.${v}`) }))} {...choose("workMode")} />
            <Input label={t("jobs.fields.city")} maxLength={JOB_LIMITS.cityMax} {...field("city")} />
            <Select
              label={t("jobs.fields.countryCode")}
              options={[{ value: "", label: t("jobs.fields.noCountry") }, ...PROFILE_COUNTRY_CODES.map((code) => ({ value: code, label: t(`profile.countries.${code}`) }))]}
              {...field("countryCode")}
            />
          </div>
        </Section>

        <Section title={t("jobs.editor.skills")} description={t("jobs.editor.skillsHelp", { max: JOB_LIMITS.skillsMax })}>
          <JobSkillPicker value={skills} onChange={setSkills} disabled={!editable} error={form.errorFor("skills", save.error)} />
        </Section>

        <Section title={t("jobs.editor.salary")} description={t("jobs.editor.salaryHelp")}>
          <div className="grid gap-4 sm:grid-cols-4">
            <Input label={t("jobs.fields.salaryMin")} inputMode="numeric" labelHint={t("common.optional")} {...field("salaryMin")} />
            <Input label={t("jobs.fields.salaryMax")} inputMode="numeric" labelHint={t("common.optional")} {...field("salaryMax")} />
            <Select
              label={t("jobs.fields.salaryCurrency")}
              options={[{ value: "", label: t("jobs.fields.choose") }, ...SALARY_CURRENCIES.map((c) => ({ value: c, label: t(`jobs.currencies.${c}`) }))]}
              {...field("salaryCurrency")}
            />
            <Select
              label={t("jobs.fields.salaryPeriod")}
              options={[{ value: "", label: t("jobs.fields.choose") }, ...PAY_PERIODS.map((p) => ({ value: p, label: t(`jobs.periods.${p}`) }))]}
              {...field("salaryPeriod")}
            />
          </div>
        </Section>

        {editable && (
          <div>
            <Button type="submit" variant={job ? "primary" : "glow"} loading={save.isPending} disabled={job !== null && !dirty}>
              {job ? t("jobs.editor.save") : t("jobs.editor.saveDraft")}
            </Button>
          </div>
        )}
      </form>

      <AlertDialog
        open={confirm === "publish"}
        onOpenChange={(open) => setConfirm(open ? "publish" : null)}
        title={t("jobs.editor.publishTitle")}
        description={t("jobs.editor.publishBody")}
        confirmLabel={t("jobs.editor.publish")}
        onConfirm={() => {
          setConfirm(null);
          publish.mutate();
        }}
      />
      <AlertDialog
        open={confirm === "close"}
        onOpenChange={(open) => setConfirm(open ? "close" : null)}
        title={t("jobs.editor.closeTitle")}
        description={t("jobs.editor.closeBody")}
        confirmLabel={t("jobs.editor.close")}
        destructive
        onConfirm={() => {
          setConfirm(null);
          close.mutate();
        }}
      />
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} headingLevel={3} />
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function BackLink() {
  const { t } = useI18n();
  return (
    <Link href="/jobs" className="inline-flex items-center gap-1 self-start type-label text-muted-foreground hover:text-foreground hover:underline">
      <ChevronLeftIcon size={16} />
      {t("jobs.editor.back")}
    </Link>
  );
}

function EditorSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-4">
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
