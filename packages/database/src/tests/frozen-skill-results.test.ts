import { describe, expect, it } from "vitest";
import { frozenSkillResults } from "../repositories/assessment-invitations";

describe("frozenSkillResults", () => {
  it("gives each covered skill a level and medal, or pending below 50 confidence or without a score", () => {
    const result = frozenSkillResults(
      ["react", "sql", "css", "go", "html"],
      [
        { skillId: "react", score: 95, confidence: 80 },
        { skillId: "sql", score: 95, confidence: 49.99 },
        { skillId: "css", score: 60, confidence: 50 },
        { skillId: "html", score: 20, confidence: 90 },
        { skillId: "unrelated", score: 99, confidence: 99 },
      ],
    );
    expect(result).toEqual([
      { skillId: "react", status: "verified", level: "EXPERT", medal: "gold" },
      { skillId: "sql", status: "pending", level: null, medal: null },
      { skillId: "css", status: "verified", level: "ADVANCED", medal: "silver" },
      { skillId: "go", status: "pending", level: null, medal: null },
      { skillId: "html", status: "verified", level: "BEGINNER", medal: null },
    ]);
  });
});
