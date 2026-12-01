import { CONFIDENCE_PER_ANSWERED_QUESTION, decodeQuestion, encodeQuestion } from "@skillprove/assessment-engine";
import { jobPublishIssues, VERIFIED_LEVEL_MIN_CONFIDENCE } from "@skillprove/shared";
import { jobPostInputSchema, rubricCriterionSchema } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { UnsafeTestDatabaseError } from "../test-database-guard";
import { checkDemoDatabaseUrl, CRITERION_TEXT, DEMO_ASSESSMENTS, DEMO_CANDIDATES, DEMO_JOBS, demoQuestionContent, parseProductionHosts } from "./demo";

const dev = "postgresql://user:hunter2@ep-dev-1.eu.aws.neon.tech/neondb";
const devPooled = "postgresql://user:hunter2@ep-dev-1-pooler.eu.aws.neon.tech/neondb";
const branch = "postgresql://user:hunter2@ep-demo-2.eu.aws.neon.tech/neondb";
const prod = "postgresql://user:hunter2@ep-prod-9.eu.aws.neon.tech/neondb";
const local = "postgres://u:p@localhost:5432/db";

type Options = { branchId?: string; nodeEnv?: string; allowDev?: boolean; productionHosts?: string };
const check = (url: string, options: Options = {}) =>
  checkDemoDatabaseUrl({
    url,
    protectedUrls: [dev],
    allowedBranchId: options.branchId,
    nodeEnv: options.nodeEnv ?? "development",
    allowDevDatabase: options.allowDev ?? false,
    productionHosts: parseProductionHosts(options.productionHosts),
  });

describe("demo seed guard", () => {
  it("allows a local database, or a named Neon branch that is not an application database", () => {
    expect(check(local)).toEqual({ requiredBranchId: null });
    expect(check(branch, { branchId: "br-demo" })).toEqual({ requiredBranchId: "br-demo" });
  });

  it("allows the configured development database only with DEMO_ALLOW_DEV_DATABASE=1", () => {
    expect(() => check(dev)).toThrow(/DEMO_ALLOW_DEV_DATABASE=1/);
    expect(check(dev, { allowDev: true })).toEqual({ requiredBranchId: null });
    expect(check(devPooled, { allowDev: true })).toEqual({ requiredBranchId: null });
  });

  it.each<[string, string, Options]>([
    ["NODE_ENV=production, even with the opt-in", dev, { nodeEnv: "production", allowDev: true }],
    ["NODE_ENV=production for a local database", local, { nodeEnv: "production" }],
    ["a host in PRODUCTION_DATABASE_HOSTS", prod, { branchId: "br-prod", productionHosts: "ep-prod-9.eu.aws.neon.tech" }],
    ["a production host given by its pooled name", prod, { branchId: "br-prod", productionHosts: " ep-prod-9-pooler.eu.aws.neon.tech , other.host" }],
    ["the development database when it is also listed as production", dev, { allowDev: true, productionHosts: "ep-dev-1.eu.aws.neon.tech" }],
    ["an unconfigured Neon database with the opt-in but no branch ID", branch, { allowDev: true }],
    ["a database that is not local or Neon", "postgresql://u:p@db.example.com/app", { branchId: "br-x" }],
  ])("refuses %s", (_label, url, options) => {
    expect(() => check(url, options)).toThrow(UnsafeTestDatabaseError);
    expect(() => check(url, options)).toThrow(/Refusing to run the demo seed/);
  });

  it("never puts a connection string in its messages", () => {
    expect(() => check(dev)).toThrow(expect.objectContaining({ message: expect.not.stringContaining("hunter2") }));
    expect(() => check(prod, { productionHosts: "ep-prod-9.eu.aws.neon.tech" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("hunter2") }),
    );
  });

  it("reads an empty production list as no production hosts", () => {
    expect(parseProductionHosts(undefined)).toEqual([]);
    expect(parseProductionHosts(" , ")).toEqual([]);
  });
});

describe("demo assessments", () => {
  it("include one that alone can reach the confidence a Skill Passport level needs", () => {
    const needed = VERIFIED_LEVEL_MIN_CONFIDENCE / CONFIDENCE_PER_ANSWERED_QUESTION;
    const perSkill = DEMO_ASSESSMENTS.flatMap((demo) => Object.keys(demo.skills).map((skill) => demo.questions.filter((q) => q.skill === skill).length));
    expect(Math.max(...perSkill)).toBeGreaterThanOrEqual(needed);
  });

  it("give every rubric criterion a description and scoring guidance an author could save", () => {
    for (const demo of DEMO_ASSESSMENTS) {
      for (const [slug, weight] of Object.entries(demo.skills)) {
        const criterion = { key: slug, title: slug, ...CRITERION_TEXT[demo.language], weight, maxScore: 10 };
        expect(rubricCriterionSchema.safeParse(criterion).success, `${demo.title}: ${slug}`).toBe(true);
      }
    }
  });

  it("let SQL and TypeScript each reach a medal in one attempt, with questions of mixed difficulty", () => {
    const needed = VERIFIED_LEVEL_MIN_CONFIDENCE / CONFIDENCE_PER_ANSWERED_QUESTION;
    for (const skill of ["sql", "typescript"]) {
      const demo = DEMO_ASSESSMENTS.find((d) => Object.keys(d.skills).length === 1 && skill in d.skills && d.questions.length >= needed);
      expect(demo, skill).toBeDefined();
      const levels = new Set(demo!.questions.map((q) => q.difficulty ?? demo!.difficulty));
      expect(levels.size).toBeGreaterThanOrEqual(3);
    }
  });

  it("are valid authoring content that scoring can read back, with weights totalling 100", () => {
    for (const demo of DEMO_ASSESSMENTS) {
      expect(Object.values(demo.skills).reduce((a, b) => a + b, 0)).toBe(100);
      expect(demo.questions.every((q) => q.skill in demo.skills)).toBe(true);
      for (const question of demo.questions) {
        // Throws if a question does not pass the authoring schema.
        const content = demoQuestionContent(question, "11111111-1111-4111-8111-111111111111", demo.difficulty);
        expect(decodeQuestion(encodeQuestion(content))).toEqual(content);
      }
    }
  });
});

describe("demo jobs", () => {
  // Each job as the API would receive it, with placeholder skill IDs.
  const asInput = (job: (typeof DEMO_JOBS)[number]) => ({
    title: job.title,
    description: job.description,
    language: job.language,
    workMode: job.workMode,
    city: job.city,
    countryCode: job.countryCode,
    employmentType: job.employmentType,
    salaryMin: job.salary?.min ?? null,
    salaryMax: job.salary?.max ?? null,
    salaryCurrency: job.salary?.currency ?? null,
    salaryPeriod: job.salary?.period ?? null,
    skills: Object.values(job.skills).map((s, i) => ({ skillId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, ...s })),
  });

  it("are valid job input that a verified company could publish", () => {
    for (const job of DEMO_JOBS) {
      const input = jobPostInputSchema.parse(asInput(job));
      expect(jobPublishIssues(input, true)).toEqual([]);
    }
  });

  it("mix remote and city jobs, required and optional skills, with and without salary", () => {
    expect(DEMO_JOBS.some((j) => j.workMode === "REMOTE")).toBe(true);
    expect(DEMO_JOBS.some((j) => j.workMode !== "REMOTE" && j.city)).toBe(true);
    expect(DEMO_JOBS.every((j) => Object.values(j.skills).some((s) => !s.isRequired))).toBe(true);
    expect(DEMO_JOBS.some((j) => j.salary === null) && DEMO_JOBS.some((j) => j.salary !== null)).toBe(true);
    expect(new Set(DEMO_JOBS.map((j) => j.id)).size).toBe(DEMO_JOBS.length);
  });
});

describe("demo candidates", () => {
  it("are marked as demo, can never receive mail, and apply to demo jobs", () => {
    const jobIds = new Set(DEMO_JOBS.map((j) => j.id));
    for (const candidate of DEMO_CANDIDATES) {
      expect(candidate.fullName).toMatch(/\(demo\)$/);
      expect(candidate.email).toMatch(/@skillprove-demo\.invalid$/);
      expect(jobIds.has(candidate.jobId)).toBe(true);
    }
    expect(new Set(DEMO_CANDIDATES.map((c) => c.email)).size).toBe(DEMO_CANDIDATES.length);
  });

  it("cover every status, with private and shared profiles", () => {
    expect(new Set(DEMO_CANDIDATES.map((c) => c.outcome))).toEqual(new Set(["SUBMITTED", "VIEWED", "SHORTLISTED", "DECLINED", "WITHDRAWN"]));
    expect(DEMO_CANDIDATES.some((c) => c.privacy.visibility === "PRIVATE")).toBe(true);
    expect(DEMO_CANDIDATES.some((c) => c.privacy.showVerifiedSkills)).toBe(true);
  });

  it("each share a skill with the job they apply to, so the fit is not zero", () => {
    for (const candidate of DEMO_CANDIDATES) {
      const job = DEMO_JOBS.find((j) => j.id === candidate.jobId)!;
      expect(Object.keys(candidate.skills).some((slug) => slug in job.skills)).toBe(true);
    }
  });
});
