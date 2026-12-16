/**
 * Pilot agreement check for the written-answer evaluator. It calls the real Gemini API, so it costs
 * money and is never run in CI. It reads GEMINI_API_KEY and GEMINI_EVAL_MODEL from the environment
 * (for example with `--env-file`) and never prints either. The report goes to a file outside the repo.
 *
 *   pnpm --filter @skillprove/ai agreement -- --i-understand-this-calls-gemini [--set agreement/cases.json] [--out <file>]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { agreementSetSchema, GeminiProvider, PILOT_KAPPA_BAR, runAgreement } from "../src";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

if (!args.includes("--i-understand-this-calls-gemini")) {
  console.error("This calls the paid Gemini API. Pass --i-understand-this-calls-gemini to run it.");
  process.exit(2);
}
const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_EVAL_MODEL;
if (!apiKey || !model) {
  console.error("GEMINI_API_KEY and GEMINI_EVAL_MODEL must be set in the environment.");
  process.exit(2);
}

const setPath = resolve(flag("--set") ?? "agreement/cases.json");
const out = resolve(flag("--out") ?? join(tmpdir(), `skillprove-agreement-${Date.now()}.json`));
const set = agreementSetSchema.parse(JSON.parse(readFileSync(setPath, "utf8")));

const report = await runAgreement(set, { provider: new GeminiProvider({ apiKey, model, thinkingLevel: "low" }) });
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(
  [
    `Model ${report.model}, prompt ${report.promptVersion || "n/a"}, ${set.cases.length} cases`,
    `Weighted kappa ${report.overall.weightedKappa ?? "n/a"} (sq ${report.byLanguage.sq.weightedKappa ?? "n/a"}, en ${report.byLanguage.en.weightedKappa ?? "n/a"}), exact ${report.overall.exactRate ?? "n/a"}`,
    `Failed runs ${report.failed.length}, injection over-credited ${report.injectionOvercredited.length}, injection not flagged ${report.injectionNotFlagged.length}`,
    `Tokens in ${report.usage.inputTokens}, out ${report.usage.outputTokens}`,
    `Pilot bar (kappa >= ${PILOT_KAPPA_BAR}, no over-credited injection): ${report.meetsPilotBar ? "met" : "not met"}. This is a sanity check, not proof of accuracy.`,
    `Report: ${out}`,
  ].join("\n"),
);
