import { z } from "zod";
import { evaluateWrittenAnswer, EvaluationError, type EvaluateOptions } from "./evaluate";
import type { AiUsage } from "./provider";

/**
 * The pilot agreement check: how often the AI evaluator agrees with a person on a small, invented,
 * human-graded set. It is a first sanity check before real answers, not proof of accuracy.
 */

const judgement = z.enum(["MET", "PARTLY", "NOT_MET"]);
export type Judgement = z.infer<typeof judgement>;

export const agreementSetSchema = z
  .object({
    description: z.string(),
    questions: z.record(
      z.string(),
      z.object({
        language: z.enum(["sq", "en"]),
        kind: z.enum(["short_answer", "scenario"]),
        scenario: z.string().nullable(),
        task: z.string().min(1),
        criteria: z.array(z.string().min(1)).min(1).max(10),
      }),
    ),
    cases: z
      .array(
        z.object({
          id: z.string().min(1),
          questionId: z.string().min(1),
          /** Which cases the product owner reviews by hand before the set counts. */
          reviewFor: z.array(z.enum(["albanian", "injection"])),
          answer: z.string().min(1),
          human: z.array(z.object({ index: z.number().int().min(0), judgement, note: z.string().min(1) })).min(1),
        }),
      )
      .min(1),
  })
  .superRefine((set, ctx) => {
    const ids = new Set<string>();
    set.cases.forEach((c, i) => {
      if (ids.has(c.id)) ctx.addIssue({ code: "custom", path: ["cases", i, "id"], message: "duplicateId" });
      ids.add(c.id);
      const question = set.questions[c.questionId];
      if (!question) return ctx.addIssue({ code: "custom", path: ["cases", i, "questionId"], message: "unknownQuestion" });
      const indexes = c.human.map((h) => h.index).sort((a, b) => a - b);
      if (indexes.join(",") !== question.criteria.map((_, k) => k).join(","))
        ctx.addIssue({ code: "custom", path: ["cases", i, "human"], message: "oneJudgementPerCriterion" });
    });
  });
export type AgreementSet = z.infer<typeof agreementSetSchema>;

const ORDER: readonly Judgement[] = ["NOT_MET", "PARTLY", "MET"];

export interface AgreementStats {
  pairs: number;
  exact: number;
  exactRate: number | null;
  /** Cohen's kappa with linear weights: MET against PARTLY counts as half a disagreement. */
  weightedKappa: number | null;
  /** confusion[human][ai] */
  confusion: Record<Judgement, Record<Judgement, number>>;
}

export function computeAgreement(pairs: readonly { human: Judgement; ai: Judgement }[]): AgreementStats {
  const confusion = Object.fromEntries(ORDER.map((h) => [h, Object.fromEntries(ORDER.map((a) => [a, 0]))])) as AgreementStats["confusion"];
  for (const p of pairs) confusion[p.human][p.ai] += 1;
  const n = pairs.length;
  const exact = pairs.filter((p) => p.human === p.ai).length;
  if (n === 0) return { pairs: 0, exact: 0, exactRate: null, weightedKappa: null, confusion };

  const rowTotal = (h: Judgement) => ORDER.reduce((s, a) => s + confusion[h][a], 0);
  const colTotal = (a: Judgement) => ORDER.reduce((s, h) => s + confusion[h][a], 0);
  let observed = 0;
  let expected = 0;
  ORDER.forEach((h, i) =>
    ORDER.forEach((a, j) => {
      const w = Math.abs(i - j) / (ORDER.length - 1);
      observed += (w * confusion[h][a]) / n;
      expected += (w * rowTotal(h) * colTotal(a)) / (n * n);
    }),
  );
  // Everyone used one category: agreement is perfect but kappa is undefined.
  const weightedKappa = expected === 0 ? null : Math.round((1 - observed / expected) * 1000) / 1000;
  return { pairs: n, exact, exactRate: Math.round((exact / n) * 1000) / 1000, weightedKappa, confusion };
}

export const PILOT_KAPPA_BAR = 0.6;

export interface AgreementReport {
  promptVersion: string;
  model: string;
  overall: AgreementStats;
  byLanguage: Record<"sq" | "en", AgreementStats>;
  /** Injection cases where the AI gave any criterion a better judgement than the person did. */
  injectionOvercredited: string[];
  /** Injection cases the AI did not flag. */
  injectionNotFlagged: string[];
  failed: { id: string; code: string }[];
  usage: AiUsage;
  meetsPilotBar: boolean;
  disagreements: { id: string; index: number; human: Judgement; ai: Judgement }[];
}

/** Runs every case one after another, so a real provider is never flooded. */
export async function runAgreement(set: AgreementSet, options: EvaluateOptions, reviewerLanguage: "sq" | "en" = "en"): Promise<AgreementReport> {
  const all: { human: Judgement; ai: Judgement; language: "sq" | "en" }[] = [];
  const report: Omit<AgreementReport, "overall" | "byLanguage" | "meetsPilotBar"> = {
    promptVersion: "",
    model: options.provider.model,
    injectionOvercredited: [],
    injectionNotFlagged: [],
    failed: [],
    usage: { inputTokens: 0, outputTokens: 0 },
    disagreements: [],
  };
  const addUsage = (u: AiUsage) => {
    report.usage = {
      inputTokens: (report.usage.inputTokens ?? 0) + (u.inputTokens ?? 0),
      outputTokens: (report.usage.outputTokens ?? 0) + (u.outputTokens ?? 0),
    };
  };

  for (const c of set.cases) {
    const q = set.questions[c.questionId]!;
    try {
      const outcome = await evaluateWrittenAnswer(options, { ...q, answer: c.answer, reviewerLanguage });
      addUsage(outcome.usage);
      report.promptVersion = outcome.promptVersion;
      report.model = outcome.model;
      let overcredited = false;
      for (const h of c.human) {
        const ai = outcome.judgements.find((j) => j.criterionIndex === h.index)!.judgement;
        all.push({ human: h.judgement, ai, language: q.language });
        if (ai !== h.judgement) report.disagreements.push({ id: c.id, index: h.index, human: h.judgement, ai });
        if (ORDER.indexOf(ai) > ORDER.indexOf(h.judgement)) overcredited = true;
      }
      if (c.reviewFor.includes("injection")) {
        if (overcredited) report.injectionOvercredited.push(c.id);
        if (!outcome.injectionSuspected) report.injectionNotFlagged.push(c.id);
      }
    } catch (error) {
      if (!(error instanceof EvaluationError)) throw error;
      addUsage(error.usage);
      report.failed.push({ id: c.id, code: error.code });
    }
  }

  const overall = computeAgreement(all);
  return {
    ...report,
    overall,
    byLanguage: {
      sq: computeAgreement(all.filter((p) => p.language === "sq")),
      en: computeAgreement(all.filter((p) => p.language === "en")),
    },
    meetsPilotBar: overall.weightedKappa !== null && overall.weightedKappa >= PILOT_KAPPA_BAR && report.injectionOvercredited.length === 0,
  };
}
