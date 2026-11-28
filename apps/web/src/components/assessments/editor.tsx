"use client";

import { ASSESSMENT_LIMITS, ASSESSMENT_STATUS_TONE, unscorableQuestionCount, type AssessmentDifficulty, type AssessmentLanguage, type AssessmentTypeName, type QuestionKind } from "@skillprove/shared";
import { assessmentUpdateSchema, fieldErrors, type AssessmentDetail, type Question } from "@skillprove/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, fieldErrorsOf, fieldMessage, queryKeys, useApiClient } from "../../lib/use-api";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BarChartIcon,
  ChevronLeftIcon,
  ClipboardIcon,
  EditIcon,
  EyeIcon,
  HistoryIcon,
  InfoIcon,
  ListIcon,
  MoreIcon,
  PlusIcon,
  SparkleIcon,
  SuccessIcon,
  TrashIcon,
  UsersIcon,
  WarningIcon,
} from "../icons";
import { Alert, AlertDialog, Badge, Button, buttonClasses, Card, CardContent, Chip, DropdownMenu, EmptyState, IconButton, IconTile, Input, Select, Skeleton, Spinner, Tabs, Textarea } from "../ui";
import { LoadError, STATUS_TILE } from "./assessment-list";
import { CandidatePreview, VersionHistory } from "./preview-and-versions";
import { QuestionDialog } from "./question-form";
import { RubricEditor } from "./rubric-editor";
import { failureReasonKey, useCompany, useOptions } from "./shared";
import { SkillPicker } from "./skill-picker";

const KIND_ICONS: Record<QuestionKind, ReactNode> = {
  multiple_choice: <SuccessIcon size={18} />,
  multiple_select: <ListIcon size={18} />,
  true_false: <BarChartIcon size={18} />,
  short_answer: <EditIcon size={18} />,
  scenario: <UsersIcon size={18} />,
  practical_task: <ClipboardIcon size={18} />,
};

/** The assessment editor: details, questions, rubric, candidate preview and version history. */
export function AssessmentEditor({ assessmentId }: { assessmentId: string }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const company = useCompany();
  const [confirm, setConfirm] = useState<"publish" | "delete" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({ queryKey: queryKeys.assessment(assessmentId, locale), queryFn: () => client.getAssessment(assessmentId), retry: false });
  const put = (data: AssessmentDetail) => queryClient.setQueryData(queryKeys.assessment(assessmentId, locale), data);

  const newDraft = useMutation({ mutationFn: () => client.createDraft(assessmentId), onSuccess: put });
  const publish = useMutation({
    mutationFn: () => client.publishAssessment(assessmentId),
    onSuccess: async () => {
      setNotice(t("assessments.editor.published"));
      await queryClient.invalidateQueries({ queryKey: ["assessment", assessmentId] });
      await queryClient.invalidateQueries({ queryKey: ["assessments"] });
    },
  });
  const remove = useMutation({
    mutationFn: () => client.deleteAssessment(assessmentId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["assessments"] });
      router.push("/assessments");
    },
  });

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label={t("assessments.editor.loading")} className="flex flex-col gap-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (query.isError) return <LoadError message={errorMessage(t, query.error)} onRetry={() => void query.refetch()} />;

  const detail = query.data;
  const status = detail.version.status;
  const isDraft = status === "DRAFT";
  const editable = isDraft && company.canAuthor;
  const actionError = publish.error ?? newDraft.error ?? remove.error;
  const tile = STATUS_TILE[status];
  const issues = detail.publishIssues;
  const unscorable = unscorableQuestionCount(detail.questions.map((q) => q.kind));

  return (
    <div className="flex flex-col gap-5" data-testid="assessment-editor" data-status={status}>
      <Link href="/assessments" className="inline-flex items-center gap-1 self-start type-label text-muted-foreground hover:text-foreground hover:underline">
        <ChevronLeftIcon size={16} />
        {t("assessments.editor.back")}
      </Link>

      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <IconTile icon={tile.icon} tone={tile.tone} />
            <div className="flex min-w-0 flex-col gap-2">
              <h2 className="break-words type-h2 text-foreground">{detail.title}</h2>
              <ul className="flex flex-wrap items-center gap-2">
                <li>
                  <Badge tone={ASSESSMENT_STATUS_TONE[status]}>{t(`assessments.status.${status}`)}</Badge>
                </li>
                <Chip>{t("assessments.list.version", { version: detail.version.version })}</Chip>
                <Chip icon={detail.creationSource === "AI_GENERATED" ? <SparkleIcon size={14} /> : undefined}>{t(`assessments.source.${detail.creationSource}`)}</Chip>
              </ul>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {editable && (
              <Button variant="glow" disabled={issues.length > 0} onClick={() => setConfirm("publish")}>
                {t("assessments.editor.publish")}
              </Button>
            )}
            {company.canDelete && (
              <DropdownMenu
                trigger={(props) => <IconButton {...props} label={t("assessments.editor.moreActions")} icon={<MoreIcon size={18} />} />}
                groups={[{ items: [{ key: "delete", label: t("assessments.editor.delete"), icon: <TrashIcon size={16} />, destructive: true, onSelect: () => setConfirm("delete") }] }]}
              />
            )}
          </div>
        </CardContent>
      </Card>

      {notice && <Alert tone="success">{notice}</Alert>}
      {actionError && <Alert tone="error">{errorMessage(t, actionError)}</Alert>}
      {!isDraft && (
        <Alert tone="info">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{t("assessments.editor.readOnly")}</span>
            {company.canAuthor && (
              <Button size="sm" variant="outline" icon={<EditIcon size={16} />} loading={newDraft.isPending} onClick={() => newDraft.mutate()} className="shrink-0">
                {t("assessments.editor.editNewDraft")}
              </Button>
            )}
          </div>
        </Alert>
      )}
      {isDraft && <Readiness issues={issues} />}
      {/* Such an assessment publishes, but never appears to candidates until AI evaluation (Milestone 12). */}
      {unscorable > 0 && (
        <Alert tone="warning" title={t("assessments.notTakeable.title")}>
          <span data-testid="not-takeable">{t("assessments.notTakeable.body", { count: unscorable })}</span>
        </Alert>
      )}

      <Tabs
        label={t("assessments.editor.title")}
        defaultValue="details"
        items={[
          { value: "details", label: t("assessments.editor.details"), icon: <InfoIcon size={16} />, content: <DetailsForm key={detail.version.updatedAt} detail={detail} editable={editable} /> },
          { value: "questions", label: `${t("assessments.editor.questions")} (${detail.questions.length})`, icon: <ListIcon size={16} />, content: <QuestionList detail={detail} editable={editable} /> },
          { value: "rubric", label: t("assessments.editor.rubric"), icon: <BarChartIcon size={16} />, content: <RubricEditor key={detail.version.updatedAt} detail={detail} editable={editable} /> },
          { value: "preview", label: t("assessments.editor.preview"), icon: <EyeIcon size={16} />, content: <CandidatePreview detail={detail} /> },
          { value: "versions", label: t("assessments.editor.versions"), icon: <HistoryIcon size={16} />, content: <VersionHistory detail={detail} canAuthor={company.canAuthor} /> },
        ]}
      />

      <AlertDialog
        open={confirm === "publish"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("assessments.editor.publish")}
        description={`${t("assessments.editor.publishConfirm", { version: detail.version.version })}${unscorable > 0 ? ` ${t("assessments.notTakeable.publishNote")}` : ""}`}
        confirmLabel={t("assessments.editor.publish")}
        onConfirm={() => {
          setConfirm(null);
          publish.mutate();
        }}
      />
      <AlertDialog
        open={confirm === "delete"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t("assessments.editor.delete")}
        description={t("assessments.editor.deleteConfirm")}
        confirmLabel={t("assessments.editor.delete")}
        destructive
        onConfirm={() => {
          setConfirm(null);
          remove.mutate();
        }}
      />
    </div>
  );
}

/** What still blocks publishing, straight from the API's `publishIssues`. Nothing is added here. */
function Readiness({ issues }: { issues: readonly string[] }) {
  const { t } = useI18n();
  const ready = issues.length === 0;
  return (
    <Card className={ready ? "border-success/40" : "border-warning/40"} data-testid="publish-readiness">
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <IconTile icon={ready ? <SuccessIcon size={18} /> : <WarningIcon size={18} />} tone={ready ? "success" : "warning"} size="sm" />
          <div className="flex min-w-0 flex-col">
            <h3 className="type-h4 text-foreground">{t("assessments.editor.readiness")}</h3>
            <p className="type-body-small text-muted-foreground">{ready ? t("assessments.editor.readyToPublish") : t("assessments.editor.issuesLeft", { count: issues.length })}</p>
          </div>
        </div>
        {!ready && (
          <ul className="flex flex-col gap-2" data-testid="publish-issues">
            {issues.map((issue) => (
              <li key={issue} className="flex items-start gap-2 type-body-small text-foreground">
                <span aria-hidden="true" className="mt-0.5 shrink-0 text-warning">
                  <WarningIcon size={16} />
                </span>
                {t(`assessments.issues.${issue as "titleRequired"}`)}
              </li>
            ))}
          </ul>
        )}
        <p className="type-caption text-muted-foreground">{t("assessments.editor.reviewRequired")}</p>
      </CardContent>
    </Card>
  );
}

function DetailsForm({ detail, editable }: { detail: AssessmentDetail; editable: boolean }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const options = useOptions();
  const [values, setValues] = useState({
    title: detail.title,
    description: detail.description ?? "",
    instructions: detail.instructions ?? "",
    language: detail.language as AssessmentLanguage,
    difficulty: detail.difficulty as AssessmentDifficulty,
    assessmentType: (detail.assessmentType ?? "KNOWLEDGE") as AssessmentTypeName,
    durationMinutes: String(detail.durationMinutes ?? 30),
    skills: detail.skills.map((s) => ({ id: s.skillId, name: s.name })),
  });
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((v) => ({ ...v, [key]: value }));

  const save = useMutation({
    mutationFn: () => {
      const parsed = assessmentUpdateSchema.safeParse({
        title: values.title,
        description: values.description,
        instructions: values.instructions,
        language: values.language,
        difficulty: values.difficulty,
        assessmentType: values.assessmentType,
        durationMinutes: Number(values.durationMinutes),
        skillIds: values.skills.map((s) => s.id),
        expectedUpdatedAt: detail.version.updatedAt,
      });
      if (!parsed.success) {
        setLocalErrors(fieldErrors(parsed.error));
        throw new Error("invalid");
      }
      setLocalErrors({});
      return client.updateAssessment(detail.id, parsed.data);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.assessment(detail.id, locale), updated);
      await queryClient.invalidateQueries({ queryKey: ["assessments"] });
    },
  });
  const errors = { ...fieldErrorsOf(save.error), ...localErrors };
  const err = (name: string) => fieldMessage(t, errors[name]);

  return (
    <Card>
      <CardContent>
        <form
          noValidate
          className="flex max-w-3xl flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Input label={t("assessments.wizard.assessmentTitle")} value={values.title} disabled={!editable} onChange={(e) => set("title", e.target.value)} maxLength={ASSESSMENT_LIMITS.titleMax} error={err("title")} />
          <Textarea label={t("assessments.wizard.assessmentDescription")} value={values.description} disabled={!editable} onChange={(e) => set("description", e.target.value)} maxLength={ASSESSMENT_LIMITS.descriptionMax} error={err("description")} />
          <Textarea label={t("assessments.editor.instructions")} rows={6} value={values.instructions} disabled={!editable} onChange={(e) => set("instructions", e.target.value)} maxLength={ASSESSMENT_LIMITS.instructionsMax} error={err("instructions")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={t("assessments.wizard.language")} value={values.language} disabled={!editable} onChange={(e) => set("language", e.target.value as AssessmentLanguage)} options={options.language} />
            <Select label={t("assessments.wizard.difficulty")} value={values.difficulty} disabled={!editable} onChange={(e) => set("difficulty", e.target.value as AssessmentDifficulty)} options={options.difficulty} />
            <Select label={t("assessments.wizard.type")} value={values.assessmentType} disabled={!editable} onChange={(e) => set("assessmentType", e.target.value as AssessmentTypeName)} options={options.type} />
            <Input label={t("assessments.wizard.duration")} type="number" inputMode="numeric" value={values.durationMinutes} disabled={!editable} onChange={(e) => set("durationMinutes", e.target.value)} error={err("durationMinutes")} />
          </div>
          {editable ? (
            <SkillPicker value={values.skills} onChange={(skills) => set("skills", skills)} error={err("skillIds")} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {values.skills.map((s) => (
                <Badge key={s.id} tone="info">
                  {s.name}
                </Badge>
              ))}
            </div>
          )}
          {save.isError && Object.keys(errors).length === 0 && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
          {save.isSuccess && <Alert tone="success">{t("assessments.editor.saved")}</Alert>}
          {editable && (
            <Button type="submit" className="self-start" loading={save.isPending}>
              {t("assessments.editor.saveDraft")}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function QuestionList({ detail, editable }: { detail: AssessmentDetail; editable: boolean }) {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ question: Question | null } | null>(null);
  const [removing, setRemoving] = useState<Question | null>(null);

  const apply = (updated: AssessmentDetail) => queryClient.setQueryData(queryKeys.assessment(detail.id, locale), updated);
  const reorder = useMutation({ mutationFn: (ids: string[]) => client.reorderQuestions(detail.id, ids), onSuccess: apply });
  const removeQuestion = useMutation({ mutationFn: (id: string) => client.removeQuestion(detail.id, id), onSuccess: apply });

  const move = (index: number, delta: -1 | 1) => {
    const ids = detail.questions.map((q) => q.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    reorder.mutate(ids);
  };
  const skillName = (id: string) => detail.skills.find((s) => s.skillId === id)?.name ?? "";

  return (
    <div className="flex flex-col gap-4" data-testid="question-list">
      {(reorder.isError || removeQuestion.isError) && <Alert tone="error">{errorMessage(t, reorder.error ?? removeQuestion.error)}</Alert>}
      {editable && (
        <Button variant="outline" icon={<PlusIcon size={16} />} className="self-start" onClick={() => setDialog({ question: null })} disabled={detail.questions.length >= ASSESSMENT_LIMITS.maxQuestions}>
          {t("assessments.question.add")}
        </Button>
      )}
      {detail.questions.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState icon={<ListIcon size={20} />} title={t("assessments.question.empty")} />
          </CardContent>
        </Card>
      ) : (
        <ol className="flex flex-col gap-3">
          {detail.questions.map((q, index) => (
            <li key={q.id}>
              <QuestionCard
                assessmentId={detail.id}
                question={q}
                skill={skillName(q.skillId)}
                editable={editable}
                first={index === 0}
                last={index === detail.questions.length - 1}
                moving={reorder.isPending}
                onMove={(delta) => move(index, delta)}
                onEdit={() => setDialog({ question: q })}
                onRemove={() => setRemoving(q)}
              />
            </li>
          ))}
        </ol>
      )}
      {dialog && <QuestionDialog detail={detail} question={dialog.question} onClose={() => setDialog(null)} />}
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t("assessments.question.remove")}
        description={t("assessments.question.removeConfirm")}
        confirmLabel={t("assessments.question.remove")}
        destructive
        onConfirm={() => {
          if (removing) removeQuestion.mutate(removing.id);
          setRemoving(null);
        }}
      />
    </div>
  );
}

function QuestionCard({
  assessmentId,
  question: q,
  skill,
  editable,
  first,
  last,
  moving,
  onMove,
  onEdit,
  onRemove,
}: {
  assessmentId: string;
  question: Question;
  skill: string;
  editable: boolean;
  first: boolean;
  last: boolean;
  moving: boolean;
  onMove: (delta: -1 | 1) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const regenerate = useRegenerate(assessmentId, q.id);
  return (
    <Card>
      <CardContent className="flex items-start gap-4">
        <IconTile icon={KIND_ICONS[q.kind]} size="sm" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-label text-foreground">{t("assessments.question.number", { position: q.position })}</span>
            <span className="type-caption text-muted-foreground">{t(`assessments.kind.${q.kind}`)}</span>
          </div>
          <p className="line-clamp-3 whitespace-pre-line text-foreground">{"prompt" in q ? q.prompt : "task" in q ? q.task : q.description}</p>
          <ul className="flex flex-wrap gap-2">
            {skill && <Chip>{skill}</Chip>}
            <Chip>{t(`assessments.difficulty.${q.difficulty}`)}</Chip>
          </ul>
          {regenerate.isPending && (
            <p className="inline-flex items-center gap-2 type-caption text-muted-foreground" role="status">
              <Spinner size="sm" />
              {t("assessments.question.regenerating")}
            </p>
          )}
          {regenerate.isError && (
            <p role="alert" className="type-caption text-destructive">
              {regenerate.error instanceof JobFailed ? t(failureReasonKey(regenerate.error.code)) : errorMessage(t, regenerate.error)}
            </p>
          )}
        </div>
        {editable && (
          <div className="flex shrink-0 items-center gap-1">
            <IconButton size="sm" label={t("assessments.question.moveUp", { position: q.position })} icon={<ArrowUpIcon size={16} />} disabled={first || moving} onClick={() => onMove(-1)} />
            <IconButton size="sm" label={t("assessments.question.moveDown", { position: q.position })} icon={<ArrowDownIcon size={16} />} disabled={last || moving} onClick={() => onMove(1)} />
            <DropdownMenu
              trigger={(props) => <IconButton {...props} size="sm" label={t("assessments.editor.questionActions", { position: q.position })} icon={<MoreIcon size={18} />} />}
              groups={[
                {
                  items: [
                    { key: "edit", label: t("assessments.question.edit"), icon: <EditIcon size={16} />, onSelect: onEdit },
                    { key: "regenerate", label: t("assessments.question.regenerate"), icon: <SparkleIcon size={16} />, disabled: regenerate.isPending, onSelect: () => regenerate.mutate() },
                    { key: "remove", label: t("assessments.question.remove"), icon: <TrashIcon size={16} />, destructive: true, onSelect: onRemove },
                  ],
                },
              ]}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

class JobFailed extends Error {
  constructor(readonly code: string | null) {
    super("job failed");
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Starts a regeneration job for one question and follows it by polling until it finishes. */
function useRegenerate(assessmentId: string, questionId: string) {
  const { locale } = useI18n();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const key = useRef(crypto.randomUUID());
  return useMutation({
    mutationFn: async () => {
      const { job } = await client.regenerateQuestion(assessmentId, questionId, null, key.current);
      let current = job;
      while (current.status === "QUEUED" || current.status === "RUNNING") {
        await sleep(2000);
        current = await client.getJob(job.id);
      }
      if (current.status !== "SUCCEEDED") throw new JobFailed(current.errorCode);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.assessment(assessmentId, locale) });
    },
    // A new attempt after a finished job needs a fresh key; a lost response can still reuse the old one.
    onSettled: () => {
      key.current = crypto.randomUUID();
    },
  });
}

export { buttonClasses };
