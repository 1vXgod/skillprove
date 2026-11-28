"use client";

import { ASSESSMENT_DIFFICULTIES, ASSESSMENT_LIMITS, ASSESSMENT_TYPES, type AssessmentDifficulty, type AssessmentLanguage, type AssessmentTypeName } from "@skillprove/shared";
import { fieldErrors, generationRequestSchema, manualAssessmentInputSchema } from "@skillprove/validation";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { errorMessage, fieldErrorsOf, fieldMessage, useApiClient } from "../../lib/use-api";
import { BarChartIcon, ChevronLeftIcon, ChevronRightIcon, ClipboardIcon, ClockIcon, EditIcon, InfoIcon, LayersIcon, PlusIcon, SparkleIcon, SuccessIcon, UsersIcon } from "../icons";
import { Alert, Button, Card, CardContent, ChipGroup, IconTile, Input, Radio, RadioGroup, Select, Stepper, Textarea, type StepState } from "../ui";
import { LoadError } from "./assessment-list";
import { useCompany, useOptions } from "./shared";
import { SkillPicker, type PickedSkill } from "./skill-picker";

type Method = "ai" | "manual";
const STEP_KEYS = ["basic", "skills", "level", "size", "method", "review", "publish"] as const;
type StepKey = (typeof STEP_KEYS)[number];
/** Steps 1-6 happen here. Step 7 (save or publish) continues in the editor, after review. */
const WIZARD_STEPS = 5;

const STEP_ICONS: Record<StepKey, ReactNode> = {
  basic: <InfoIcon size={20} />,
  skills: <LayersIcon size={20} />,
  level: <BarChartIcon size={20} />,
  size: <ClockIcon size={20} />,
  method: <SparkleIcon size={20} />,
  review: <ClipboardIcon size={20} />,
  publish: <SuccessIcon size={20} />,
};
const TYPE_ICONS: Record<AssessmentTypeName, ReactNode> = { KNOWLEDGE: <InfoIcon size={18} />, PRACTICAL: <EditIcon size={18} />, SCENARIO_BASED: <UsersIcon size={18} /> };

interface Draft {
  title: string;
  description: string;
  language: AssessmentLanguage;
  skills: PickedSkill[];
  levels: Record<string, AssessmentDifficulty>;
  difficulty: AssessmentDifficulty;
  assessmentType: AssessmentTypeName;
  durationMinutes: string;
  questionCount: string;
  additional: string;
  method: Method;
}

export function AssessmentWizard() {
  const { t, locale } = useI18n();
  const client = useApiClient();
  const router = useRouter();
  const company = useCompany();
  const options = useOptions();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({
    title: "",
    description: "",
    language: locale,
    skills: [],
    levels: {},
    difficulty: "INTERMEDIATE",
    assessmentType: "KNOWLEDGE",
    durationMinutes: "30",
    questionCount: "8",
    additional: "",
    method: "ai",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const cardRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // One key per wizard, so a double click or a retry after a lost response reuses the same job.
  const idempotencyKey = useRef(crypto.randomUUID());
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const generationInput = () => ({
    title: draft.title,
    description: draft.description,
    skills: draft.skills.map((s) => ({ skillId: s.id, expectedLevel: draft.levels[s.id] ?? draft.difficulty })),
    difficulty: draft.difficulty,
    assessmentType: draft.assessmentType,
    questionCount: Number(draft.questionCount),
    durationMinutes: Number(draft.durationMinutes),
    language: draft.language,
    additionalInstructions: draft.additional,
  });
  const manualInput = () => ({
    title: draft.title,
    description: draft.description,
    instructions: "",
    skillIds: draft.skills.map((s) => s.id),
    difficulty: draft.difficulty,
    assessmentType: draft.assessmentType,
    durationMinutes: Number(draft.durationMinutes),
    language: draft.language,
  });

  const start = useMutation({
    mutationFn: async () => {
      if (!company.companyId) throw new Error("no company");
      if (draft.method === "ai") {
        const input = generationRequestSchema.parse(generationInput());
        const { job } = await client.startGeneration(company.companyId, input, idempotencyKey.current);
        return `/assessments/generation/${job.id}`;
      }
      const input = manualAssessmentInputSchema.parse(manualInput());
      const created = await client.createAssessment(company.companyId, input);
      return `/assessments/${created.id}`;
    },
    onSuccess: (path) => router.push(path),
  });

  /** Checks the current step with the same schemas the API uses. Returns true when it can continue. */
  function validate(current: number): boolean {
    const found: Record<string, string> = {};
    const request = draft.method === "ai" ? generationRequestSchema.safeParse(generationInput()) : manualAssessmentInputSchema.safeParse(manualInput());
    if (!request.success) Object.assign(found, fieldErrors(request.error));
    const forStep: Record<number, string[]> = {
      0: draft.method === "manual" ? ["title"] : [],
      1: ["skills", "skillIds"],
      2: ["difficulty", "assessmentType"],
      3: ["durationMinutes", "questionCount"],
      4: [],
      5: Object.keys(found),
    };
    const relevant = Object.fromEntries(Object.entries(found).filter(([field]) => forStep[current]?.includes(field)));
    setErrors(relevant);
    return Object.keys(relevant).length === 0;
  }
  const serverErrors = fieldErrorsOf(start.error);
  const fieldError = (name: string) => fieldMessage(t, errors[name] ?? serverErrors[name]);

  if (company.query.isError) return <LoadError message={errorMessage(t, company.query.error)} onRetry={() => void company.query.refetch()} />;
  if (company.query.isSuccess && !company.companyId) return <Alert tone="warning">{t("assessments.noCompany")}</Alert>;
  if (company.query.isSuccess && !company.canAuthor) return <Alert tone="warning">{t("assessments.noPermission")}</Alert>;

  const last = step === WIZARD_STEPS;
  /** Moves to a step and puts focus on its heading, so screen readers hear where they are. */
  const go = (target: number) => {
    setStep(target);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  /** Validates, then continues; on failure the first invalid field gets focus. */
  const advance = (onValid: () => void) => {
    if (validate(step)) return onValid();
    requestAnimationFrame(() => cardRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  const stepKey: StepKey = STEP_KEYS[step] ?? "review";
  const stepName = t(`assessments.wizard.steps.${stepKey}`);

  return (
    <div className="flex max-w-3xl flex-col gap-6" data-testid="assessment-wizard">
      <nav aria-label={t("assessments.wizard.title")} className="flex flex-col gap-4">
        <p className="type-label text-muted-foreground" aria-live="polite">
          {t("assessments.wizard.step", { current: step + 1, total: STEP_KEYS.length })}
          <span className="sm:hidden"> · {stepName}</span>
        </p>
        {/* Seven steps do not fit a phone; there the line above names the current one. */}
        <Stepper
          className="hidden sm:flex"
          steps={STEP_KEYS.map((key, index) => {
            const state: StepState = index < step ? "done" : index === step ? "active" : "pending";
            return { key, label: t(`assessments.wizard.steps.${key}`), state, stateLabel: t(`assessments.generation.stepState.${state}`), showSpinner: false };
          })}
        />
      </nav>

      <div ref={cardRef}>
        <Card>
          <CardContent className="flex flex-col gap-5">
            <div className="flex items-center gap-3">
              <IconTile icon={STEP_ICONS[stepKey]} />
              <div className="flex min-w-0 flex-col">
                <h2 ref={headingRef} tabIndex={-1} className="type-h3 text-foreground outline-none">
                  {stepName}
                </h2>
                <p className="type-body-small text-muted-foreground">{t(`assessments.wizard.help.${stepKey === "publish" ? "review" : stepKey}`)}</p>
              </div>
            </div>

            {step === 0 && (
              <>
                <Input
                  label={t("assessments.wizard.assessmentTitle")}
                  helperText={draft.method === "ai" ? t("assessments.wizard.assessmentTitleHint") : undefined}
                  value={draft.title}
                  onChange={(e) => set("title", e.target.value)}
                  maxLength={ASSESSMENT_LIMITS.titleMax}
                  error={fieldError("title")}
                />
                <Textarea label={t("assessments.wizard.assessmentDescription")} value={draft.description} onChange={(e) => set("description", e.target.value)} maxLength={ASSESSMENT_LIMITS.descriptionMax} />
                <Select label={t("assessments.wizard.language")} value={draft.language} onChange={(e) => set("language", e.target.value as AssessmentLanguage)} options={options.language} />
              </>
            )}

            {step === 1 && (
              <>
                <SkillPicker value={draft.skills} onChange={(skills) => set("skills", skills)} error={fieldError("skills") ?? fieldError("skillIds")} />
                {draft.method === "ai" &&
                  draft.skills.map((skill) => (
                    <div key={skill.id} className="flex flex-col gap-2">
                      <span aria-hidden="true" className="type-label text-foreground">
                        {t("assessments.wizard.expectedLevel", { name: skill.name })}
                      </span>
                      <ChipGroup
                        legend={t("assessments.wizard.expectedLevel", { name: skill.name })}
                        name={`level-${skill.id}`}
                        value={draft.levels[skill.id] ?? draft.difficulty}
                        onChange={(level) => set("levels", { ...draft.levels, [skill.id]: level })}
                        options={ASSESSMENT_DIFFICULTIES.map((value) => ({ value, label: t(`assessments.difficulty.${value}`) }))}
                      />
                    </div>
                  ))}
              </>
            )}

            {step === 2 && (
              <>
                <RadioGroup legend={t("assessments.wizard.difficulty")}>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {ASSESSMENT_DIFFICULTIES.map((value) => (
                      <Radio key={value} card icon={<BarChartIcon size={18} />} name="difficulty" label={t(`assessments.difficulty.${value}`)} checked={draft.difficulty === value} onChange={() => set("difficulty", value)} />
                    ))}
                  </div>
                </RadioGroup>
                {fieldError("difficulty") && <p className="type-body-small text-destructive">{fieldError("difficulty")}</p>}
                <RadioGroup legend={t("assessments.wizard.type")}>
                  {ASSESSMENT_TYPES.map((value) => (
                    <Radio
                      key={value}
                      card
                      icon={TYPE_ICONS[value]}
                      name="assessmentType"
                      label={t(`assessments.type.${value}`)}
                      description={t(`assessments.typeHelp.${value}`)}
                      checked={draft.assessmentType === value}
                      onChange={() => set("assessmentType", value)}
                    />
                  ))}
                </RadioGroup>
                {fieldError("assessmentType") && <p className="type-body-small text-destructive">{fieldError("assessmentType")}</p>}
              </>
            )}

            {step === 3 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label={t("assessments.wizard.duration")}
                  type="number"
                  inputMode="numeric"
                  min={ASSESSMENT_LIMITS.minDurationMinutes}
                  max={ASSESSMENT_LIMITS.maxDurationMinutes}
                  value={draft.durationMinutes}
                  onChange={(e) => set("durationMinutes", e.target.value)}
                  error={fieldError("durationMinutes")}
                />
                <Input
                  label={t("assessments.wizard.questionCount")}
                  type="number"
                  inputMode="numeric"
                  min={ASSESSMENT_LIMITS.minQuestions}
                  max={ASSESSMENT_LIMITS.maxQuestions}
                  value={draft.questionCount}
                  onChange={(e) => set("questionCount", e.target.value)}
                  error={fieldError("questionCount")}
                  helperText={draft.method === "manual" ? t("assessments.wizard.manualCountHelp") : undefined}
                  disabled={draft.method === "manual"}
                />
              </div>
            )}

            {step === 4 && (
              <>
                <RadioGroup legend={t("assessments.wizard.steps.method")}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Radio card icon={<SparkleIcon size={18} />} name="method" label={t("assessments.wizard.methodAi")} description={t("assessments.wizard.methodAiHelp")} checked={draft.method === "ai"} onChange={() => set("method", "ai")} />
                    <Radio card icon={<EditIcon size={18} />} name="method" label={t("assessments.wizard.methodManual")} description={t("assessments.wizard.methodManualHelp")} checked={draft.method === "manual"} onChange={() => set("method", "manual")} />
                  </div>
                </RadioGroup>
                {draft.method === "ai" && (
                  <Textarea
                    label={t("assessments.wizard.additional")}
                    helperText={t("assessments.wizard.additionalHint")}
                    value={draft.additional}
                    onChange={(e) => set("additional", e.target.value)}
                    maxLength={ASSESSMENT_LIMITS.additionalInstructionsMax}
                    error={fieldError("additionalInstructions")}
                  />
                )}
              </>
            )}

            {step === 5 && (
              <>
                <dl className="grid gap-3 sm:grid-cols-2" data-testid="wizard-summary">
                  <Summary label={t("assessments.wizard.assessmentTitle")} value={draft.title || "—"} step={0} onEdit={go} />
                  <Summary label={t("assessments.wizard.language")} value={t(`assessments.language.${draft.language}`)} step={0} onEdit={go} />
                  <Summary label={t("assessments.wizard.steps.skills")} value={draft.skills.map((s) => s.name).join(", ")} step={1} onEdit={go} />
                  <Summary label={t("assessments.wizard.difficulty")} value={t(`assessments.difficulty.${draft.difficulty}`)} step={2} onEdit={go} />
                  <Summary label={t("assessments.wizard.type")} value={t(`assessments.type.${draft.assessmentType}`)} step={2} onEdit={go} />
                  <Summary label={t("assessments.wizard.duration")} value={draft.durationMinutes} step={3} onEdit={go} />
                  <Summary label={t("assessments.wizard.questionCount")} value={draft.method === "ai" ? draft.questionCount : "—"} step={3} onEdit={go} />
                  <Summary label={t("assessments.wizard.steps.method")} value={draft.method === "ai" ? t("assessments.wizard.methodAi") : t("assessments.wizard.methodManual")} step={4} onEdit={go} />
                </dl>
                {draft.method === "ai" && <Alert tone="info">{t("assessments.wizard.aiNotice")}</Alert>}
                <p className="type-body-small text-muted-foreground">{t("assessments.wizard.laterInEditor")}</p>
              </>
            )}

            {start.isError && !Object.keys(serverErrors).length && <Alert tone="error">{errorMessage(t, start.error)}</Alert>}
          </CardContent>
        </Card>
      </div>

      {/* Stays in reach on long steps. */}
      <div className="sticky bottom-4 z-[var(--sp-z-sticky)] flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3 shadow-card">
        <Button type="button" variant="ghost" icon={<ChevronLeftIcon size={16} />} disabled={step === 0 || start.isPending} onClick={() => go(step - 1)}>
          {t("assessments.wizard.back")}
        </Button>
        {last ? (
          <Button type="button" variant="glow" icon={draft.method === "ai" ? <SparkleIcon size={16} /> : <PlusIcon size={16} />} loading={start.isPending} onClick={() => advance(() => start.mutate())}>
            {draft.method === "ai" ? t("assessments.wizard.generate") : t("assessments.wizard.createDraft")}
          </Button>
        ) : (
          <Button type="button" onClick={() => advance(() => go(step + 1))}>
            {t("assessments.wizard.next")}
            <ChevronRightIcon size={16} />
          </Button>
        )}
      </div>
    </div>
  );
}

function Summary({ label, value, step, onEdit }: { label: string; value: string; step: number; onEdit: (step: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="type-caption text-muted-foreground">{label}</dt>
        <dd className="break-words type-body-small text-foreground">{value}</dd>
      </div>
      <button
        type="button"
        onClick={() => onEdit(step)}
        aria-label={t("assessments.wizard.editStep", { step: label })}
        className="shrink-0 rounded-md px-1 type-label text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {t("assessments.wizard.edit")}
      </button>
    </div>
  );
}
