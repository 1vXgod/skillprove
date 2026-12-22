import { describe, expect, it } from "vitest";
import { UnsafeTestDatabaseError } from "../test-database-guard";
import { DEMO_ASSESSMENTS, demoQuestionContent } from "./demo";
import { checkPlatformSeedTarget, describePlatformAssessments, PLATFORM_ASSESSMENTS } from "./platform-assessments";

const dev = "postgresql://user:hunter2@ep-dev-1.eu.aws.neon.tech/neondb";
const prod = "postgresql://user:hunter2@ep-prod-9.eu-central-1.aws.neon.tech/neondb";
const prodPooled = "postgresql://user:hunter2@ep-prod-9-pooler.eu-central-1.aws.neon.tech/neondb";
const prodHost = "ep-prod-9.eu-central-1.aws.neon.tech";

const check = (url: string | undefined, confirmHost: string | undefined) => checkPlatformSeedTarget({ url, confirmHost, protectedUrls: [dev] });

describe("platform seed guard", () => {
  it("runs only when --confirm-host names the target's host", () => {
    expect(() => check(prod, prodHost)).not.toThrow();
    expect(() => check(prodPooled, prodHost)).not.toThrow();
    expect(() => check(prod, `  ${prodHost.toUpperCase()} `)).not.toThrow();
  });

  it.each<[string, string | undefined, string | undefined, RegExp]>([
    ["no target", undefined, prodHost, /PLATFORM_SEED_DATABASE_URL/],
    ["no confirmation", prod, undefined, /--confirm-host/],
    ["a confirmation for another host", prod, "ep-other-1.eu-central-1.aws.neon.tech", /does not match/],
    ["the development database, even when confirmed", dev, "ep-dev-1.eu.aws.neon.tech", /configured application database/],
  ])("refuses %s", (_label, url, confirmHost, message) => {
    expect(() => check(url, confirmHost)).toThrow(UnsafeTestDatabaseError);
    expect(() => check(url, confirmHost)).toThrow(message);
  });

  it("never puts a URL, a password or a host in its messages", () => {
    for (const [url, host] of [[prod, "ep-wrong.neon.tech"], [dev, "ep-dev-1.eu.aws.neon.tech"]] as const) {
      try {
        check(url, host);
      } catch (error) {
        const message = (error as Error).message;
        expect(message).not.toMatch(/hunter2|postgresql:|ep-prod-9|ep-dev-1|ep-wrong/);
      }
    }
  });
});

describe("platform assessments", () => {
  it("are the six development assessments under their own fixed IDs", () => {
    expect(PLATFORM_ASSESSMENTS).toHaveLength(DEMO_ASSESSMENTS.length);
    const ids = PLATFORM_ASSESSMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(DEMO_ASSESSMENTS.map((a) => a.id)).not.toContain(id);
    expect(PLATFORM_ASSESSMENTS.map((a) => a.title)).toEqual(DEMO_ASSESSMENTS.map((a) => a.title));
  });

  it("are takeable: objective questions only, a time limit, and skill weights totalling 100", () => {
    for (const a of PLATFORM_ASSESSMENTS) {
      expect(a.durationMinutes).toBeGreaterThan(0);
      expect(Object.values(a.skills).reduce((sum, w) => sum + w, 0)).toBe(100);
      for (const q of a.questions) {
        expect(["multiple_choice", "multiple_select", "true_false"]).toContain(q.kind);
        expect(Object.keys(a.skills)).toContain(q.skill);
        // Parsed by the same schema the authoring API uses.
        expect(() => demoQuestionContent(q, "00000000-0000-4000-8000-000000000000", a.difficulty)).not.toThrow();
      }
    }
  });

  it("describes what a run would insert", () => {
    expect(describePlatformAssessments().map((a) => [a.title, a.language, a.questions])).toEqual([
      ["JavaScript basics", "en", DEMO_ASSESSMENTS[0]!.questions.length],
      ["Pyetje SQL", "sq", DEMO_ASSESSMENTS[1]!.questions.length],
      ["React with TypeScript", "en", DEMO_ASSESSMENTS[2]!.questions.length],
      ["JavaScript intermediate", "en", 10],
      ["SQL në praktikë", "sq", 12],
      ["TypeScript in practice", "en", 12],
    ]);
  });
});
