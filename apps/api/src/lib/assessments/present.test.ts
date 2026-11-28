import type { AssessmentRecord } from "@skillprove/database";
import { assessmentDetailSchema } from "@skillprove/validation";
import { describe, expect, it } from "vitest";
import { toDetail } from "./present";

const NOW = new Date("2026-11-28T10:00:00.000Z");
const SKILL = "11111111-1111-4111-8111-111111111111";

/** Only the fields `toDetail` reads; the full row type comes from Prisma. */
function record(criterion: { description: string | null; scoringGuidance: string | null; maxScore?: number | null }): AssessmentRecord {
  return {
    id: "de300000-0000-4000-8000-000000000006",
    companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    creationSource: "HUMAN",
    createdAt: NOW,
    hasOpenDraft: false,
    hasPublishedVersion: true,
    working: {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      version: 1,
      status: "PUBLISHED",
      title: "TypeScript in practice",
      description: null,
      instructions: null,
      language: "en",
      difficulty: "INTERMEDIATE",
      assessmentType: "KNOWLEDGE",
      durationMinutes: 20,
      aiJobId: null,
      publishedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      skills: [{ skillId: SKILL, weight: 100 }],
      questions: [],
      rubrics: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          version: 1,
          publishedAt: NOW,
          criteria: [{ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", key: "typescript", title: "TypeScript", weight: 100, skillId: SKILL, maxScore: criterion.maxScore ?? null, description: criterion.description, scoringGuidance: criterion.scoringGuidance }],
        },
      ],
    },
  } as unknown as AssessmentRecord;
}

describe("toDetail", () => {
  // Regression: demo assessments store criteria with no description or guidance (automatic
  // scoring needs neither). The response failed the client's contract and the editor showed
  // a generic error.
  it("sends criteria without a description or scoring guidance in a shape the client accepts", () => {
    const detail = toDetail(record({ description: null, scoringGuidance: null }));
    expect(detail.rubric?.criteria[0]).toMatchObject({ description: "", scoringGuidance: "", maxScore: 10 });
    const parsed = assessmentDetailSchema.safeParse(JSON.parse(JSON.stringify(detail)));
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."))).toEqual([]);
  });

  it("keeps stored text as it is", () => {
    const detail = toDetail(record({ description: "Reads types.", scoringGuidance: "Scored automatically.", maxScore: 5 }));
    expect(detail.rubric?.criteria[0]).toMatchObject({ description: "Reads types.", scoringGuidance: "Scored automatically.", maxScore: 5 });
    expect(assessmentDetailSchema.safeParse(JSON.parse(JSON.stringify(detail))).success).toBe(true);
  });
});
