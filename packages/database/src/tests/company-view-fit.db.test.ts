import { calculateFit, companyViewFit, type FitJob } from "@skillprove/shared";
import { describe, expect, it } from "vitest";
import { getProfilePreview } from "../repositories/candidate-view";
import { loadFitCandidate } from "../repositories/job-feed";
import { recordVerifiedSkillScore } from "../repositories/verified-skill-scores";
import { createCandidate, createCompletedEvaluation, createSkill, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("company-view fit through the real profile view", () => {
  const db = useTestDatabase();

  it("is unchanged by hidden location and verified scores, and matches the candidate's own fit once they are shown", async () => {
    const [claimed, proven] = [await createSkill(db), await createSkill(db)];
    const job: FitJob = {
      workMode: "ONSITE",
      city: "Prishtinë",
      countryCode: "XK",
      employmentType: "FULL_TIME",
      skills: [
        { skillId: proven.id, isRequired: true, minimumLevel: "INTERMEDIATE" },
        { skillId: claimed.id, isRequired: false, minimumLevel: "BEGINNER" },
      ],
    };
    const user = await createCandidate(db);
    const profile = await db.candidateProfile.update({
      where: { userId: user.id },
      data: { city: "Prishtinë", countryCode: "XK", availability: { create: { workModes: ["ONSITE"], employmentTypes: ["FULL_TIME"] } } },
    });
    await db.userSkill.create({ data: { userId: user.id, skillId: claimed.id, selfReportedLevel: "ADVANCED" } });
    const { evaluation } = await createCompletedEvaluation(db, { skillId: proven.id, candidateUserId: user.id, score: 70 });
    await recordVerifiedSkillScore(db, { userId: user.id, skillId: proven.id, score: 70, confidence: 60, highestDifficulty: "INTERMEDIATE", formulaVersion: "test", evidence: [{ evaluationId: evaluation.id, weight: 100 }] });

    // Defaults are private: location and verified skills hidden.
    const fitNow = async () => {
      const preview = await getProfilePreview(db, user.id, "en");
      if (!preview) throw new Error("no profile");
      return companyViewFit(job, preview.view);
    };
    const hidden = await fitNow();
    expect(hidden.logistics.location).toBe(0.5);
    expect(hidden.skills.find((s) => s.skillId === proven.id)?.evidence).toBe("none");

    // Changing what is hidden changes nothing the company gets.
    await db.candidateProfile.update({ where: { id: profile.id }, data: { city: "Tirana", countryCode: "AL" } });
    const { evaluation: better } = await createCompletedEvaluation(db, { skillId: proven.id, candidateUserId: user.id, score: 95 });
    await recordVerifiedSkillScore(db, { userId: user.id, skillId: proven.id, score: 95, confidence: 90, highestDifficulty: "ADVANCED", formulaVersion: "test", evidence: [{ evaluationId: better.id, weight: 100 }] });
    expect(await fitNow()).toEqual(hidden);

    // Shown, it is the candidate's own live fit.
    await db.candidateProfile.update({ where: { id: profile.id }, data: { city: "Prishtinë", countryCode: "XK", privacySettings: { update: { showLocation: true, showVerifiedSkills: true } } } });
    const shown = await fitNow();
    expect(shown).toEqual(calculateFit(job, await loadFitCandidate(db, user.id)));
    expect(shown.fit).toBeGreaterThan(hidden.fit);
  });
});
