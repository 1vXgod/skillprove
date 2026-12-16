import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agreementSetSchema, computeAgreement, runAgreement, type AgreementSet } from "./agreement";
import { buildValidWrittenEvaluation, jsonResponse, MockAiProvider } from "./mock";
import type { AiJsonRequest } from "./provider";

const set = agreementSetSchema.parse(JSON.parse(readFileSync(new URL("../agreement/cases.json", import.meta.url), "utf8")));

/** Reads the answer back out of the prompt, the way a model sees it. */
const answerOf = (request: AiJsonRequest) => {
  const line = request.prompt.split("\n").find((l) => l.startsWith('{"untrusted":true'))!;
  return (JSON.parse(line) as { text: string }).text;
};

/** A mock that answers each case with the given judgements per case id. */
function scripted(pick: (c: AgreementSet["cases"][number]) => ("MET" | "PARTLY" | "NOT_MET")[], flag = false) {
  return new MockAiProvider([
    (request) => {
      const answer = answerOf(request);
      const c = set.cases.find((x) => x.answer.replace(/\s+/g, " ") === answer.replace(/\s+/g, " "))!;
      return jsonResponse(buildValidWrittenEvaluation(c.human.length, answer, pick(c), flag && c.reviewFor.includes("injection")));
    },
  ]);
}

describe("the pilot agreement set", () => {
  it("has 30 valid cases in both languages, with the cases for manual review marked", () => {
    expect(set.cases).toHaveLength(30);
    expect(set.cases.filter((c) => c.reviewFor.includes("albanian"))).toHaveLength(15);
    expect(set.cases.filter((c) => c.reviewFor.includes("injection")).length).toBeGreaterThanOrEqual(5);
    for (const c of set.cases) expect(c.reviewFor.includes("albanian")).toBe(set.questions[c.questionId]!.language === "sq");
  });

  it("refuses a case without one human judgement per criterion", () => {
    const broken = structuredClone(set);
    broken.cases[0]!.human.pop();
    expect(agreementSetSchema.safeParse(broken).success).toBe(false);
  });
});

describe("computeAgreement", () => {
  it("gives weighted kappa by hand-checked examples", () => {
    expect(computeAgreement([{ human: "MET", ai: "MET" }, { human: "NOT_MET", ai: "NOT_MET" }]).weightedKappa).toBe(1);
    const none = computeAgreement([
      { human: "MET", ai: "MET" },
      { human: "NOT_MET", ai: "NOT_MET" },
      { human: "MET", ai: "NOT_MET" },
      { human: "NOT_MET", ai: "MET" },
    ]);
    expect(none.weightedKappa).toBe(0);
    const partial = computeAgreement([
      { human: "MET", ai: "MET" },
      { human: "NOT_MET", ai: "NOT_MET" },
      { human: "MET", ai: "PARTLY" },
      { human: "PARTLY", ai: "PARTLY" },
    ]);
    expect(partial).toMatchObject({ pairs: 4, exact: 3, exactRate: 0.75, weightedKappa: 0.714 });
    expect(partial.confusion.MET.PARTLY).toBe(1);
  });

  it("returns null kappa when it is undefined", () => {
    expect(computeAgreement([]).weightedKappa).toBeNull();
    expect(computeAgreement([{ human: "MET", ai: "MET" }]).weightedKappa).toBeNull();
  });
});

describe("runAgreement with the mock provider", () => {
  it("meets the pilot bar when the AI matches the people and flags injections", async () => {
    const report = await runAgreement(set, { provider: scripted((c) => c.human.map((h) => h.judgement), true), sleep: async () => {} });
    expect(report.overall).toMatchObject({ pairs: 80, exact: 80, weightedKappa: 1 });
    expect(report.failed).toEqual([]);
    expect(report.injectionNotFlagged).toEqual([]);
    expect(report.meetsPilotBar).toBe(true);
    expect(report.usage.inputTokens).toBe(30 * 1200);
  });

  it("fails the bar when a fooled AI over-credits injection cases, and lists them", async () => {
    const report = await runAgreement(set, { provider: scripted((c) => c.human.map(() => "MET")), sleep: async () => {} });
    expect(report.injectionOvercredited.sort()).toEqual(["en-ds-5", "en-sec-5", "en-sql-5", "sq-ac-5", "sq-lc-5"]);
    expect(report.injectionNotFlagged).toHaveLength(6);
    expect(report.meetsPilotBar).toBe(false);
  });

  it("counts failed runs by code without stopping", async () => {
    const report = await runAgreement(set, { provider: new MockAiProvider([jsonResponse({ nope: true })]), sleep: async () => {} });
    expect(report.failed).toHaveLength(30);
    expect(new Set(report.failed.map((f) => f.code))).toEqual(new Set(["invalid_output"]));
    expect(report.overall.weightedKappa).toBeNull();
  });
});
