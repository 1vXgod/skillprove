import { describe, expect, it } from "vitest";
import { createCompany } from "../repositories/companies";
import { anonymizeIdentity } from "../repositories/identity";
import {
  createJobApplication,
  listJobApplications,
  listMyJobApplications,
  openJobApplication,
  setJobApplicationStatus,
  withdrawJobApplication,
} from "../repositories/job-applications";
import { closeJobPost, createJobPost, publishJobPost } from "../repositories/job-posts";
import { createCandidate, createSkill, createUser, hasNoTestDatabase, useTestDatabase } from "./support";

describe.skipIf(hasNoTestDatabase)("job applications", () => {
  const db = useTestDatabase();

  /** A verified company with an owner and the given roles, and one open job. */
  async function openJob(...roles: ("ADMIN" | "RECRUITER" | "REVIEWER" | "VIEWER")[]) {
    const owner = await createUser(db);
    const company = await createCompany(db, owner.id, { name: `Apply ${crypto.randomUUID().slice(0, 8)}`, description: null, websiteUrl: null, countryCode: "XK" });
    await db.company.update({ where: { id: company.id }, data: { verificationStatus: "VERIFIED", verifiedAt: new Date() } });
    const members: Record<string, string> = {};
    for (const role of roles) {
      const user = await createUser(db);
      await db.companyMember.create({ data: { companyId: company.id, userId: user.id, role } });
      members[role] = user.id;
    }
    const skill = await createSkill(db);
    const draft = await createJobPost(db, owner.id, company.id, {
      title: "Backend developer",
      description: "Build our API.",
      workMode: "REMOTE",
      city: null,
      countryCode: null,
      employmentType: "FULL_TIME",
      language: "en",
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: null,
      salaryPeriod: null,
      skills: [{ skillId: skill.id, isRequired: true, minimumLevel: "INTERMEDIATE" }],
    });
    await publishJobPost(db, owner.id, draft.id);
    return { companyId: company.id, jobId: draft.id, owner: owner.id, members };
  }

  const input = (fit = 58) => ({
    fit: { version: "fit-v1", fit, breakdown: { parts: { required: 0.5, optional: null, logistics: 1 } } },
    consent: { consentedAt: new Date(), shown: { fullName: "Test Candidate", verifiedSkills: [{ name: "SQL", score: 72 }] } },
  });

  it("stores the snapshot and consent record once, notifies recruiters with IDs only, and refuses a second application", async () => {
    const { companyId, jobId, owner, members } = await openJob("ADMIN", "RECRUITER", "VIEWER", "REVIEWER");
    const candidate = await createCandidate(db);

    const application = await createJobApplication(db, candidate.id, jobId, input());
    expect(application).toMatchObject({ status: "SUBMITTED", companyId, fit: 58, fitVersion: "fit-v1", consentShown: { fullName: "Test Candidate" } });
    expect(await db.auditLog.count({ where: { action: "job_application.submitted", targetId: application.id, actorId: candidate.id } })).toBe(1);

    const notified = await db.notification.findMany({ where: { type: "APPLICATION_UPDATE", payload: { path: ["applicationId"], equals: application.id } }, select: { userId: true, payload: true } });
    expect(notified.map((n) => n.userId).sort()).toEqual([owner, members.ADMIN, members.RECRUITER].sort());
    expect(notified[0]?.payload).toEqual({ companyId, jobPostId: jobId, applicationId: application.id });

    await expect(createJobApplication(db, candidate.id, jobId, input())).rejects.toMatchObject({ reason: "duplicate" });
    expect(await listMyJobApplications(db, candidate.id)).toHaveLength(1);
  });

  it("takes applications only for open jobs of verified companies", async () => {
    const closed = await openJob();
    await closeJobPost(db, closed.owner, closed.jobId);
    const candidate = await createCandidate(db);
    await expect(createJobApplication(db, candidate.id, closed.jobId, input())).rejects.toMatchObject({ reason: "job_closed" });

    const paused = await openJob();
    await db.company.update({ where: { id: paused.companyId }, data: { verificationStatus: "UNVERIFIED", verifiedAt: null } });
    await expect(createJobApplication(db, candidate.id, paused.jobId, input())).rejects.toMatchObject({ reason: "job_closed" });

    // The database refuses it too, whoever writes.
    await expect(
      db.jobApplication.create({ data: { jobPostId: closed.jobId, companyId: closed.companyId, candidateUserId: candidate.id, fitVersion: "fit-v1", fit: 50, fitBreakdown: {}, consentedAt: new Date(), consentShown: {} } }),
    ).rejects.toThrow(/job_application_job_closed/);
  });

  it("lets only owners, admins and recruiters read applicants; opening marks it viewed once, without telling the candidate", async () => {
    const { companyId, jobId, members } = await openJob("RECRUITER", "VIEWER");
    const candidate = await createCandidate(db);
    const { id } = await createJobApplication(db, candidate.id, jobId, input());

    await expect(listJobApplications(db, members.VIEWER!, companyId, jobId)).rejects.toMatchObject({ reason: "forbidden" });
    await expect(openJobApplication(db, members.VIEWER!, companyId, id)).rejects.toMatchObject({ reason: "forbidden" });
    expect(await listJobApplications(db, members.RECRUITER!, companyId, jobId)).toHaveLength(1);

    const first = await openJobApplication(db, members.RECRUITER!, companyId, id);
    expect(first.status).toBe("VIEWED");
    const again = await openJobApplication(db, members.RECRUITER!, companyId, id);
    expect(again.viewedAt?.getTime()).toBe(first.viewedAt?.getTime());
    expect(await db.auditLog.count({ where: { action: "job_application.viewed", targetId: id } })).toBe(1);
    expect(await db.notification.count({ where: { userId: candidate.id } })).toBe(0);

    // Another company's member cannot reach it.
    const other = await openJob("RECRUITER");
    await expect(openJobApplication(db, other.members.RECRUITER!, other.companyId, id)).rejects.toMatchObject({ reason: "not_found" });
  });

  it("shortlists and declines with a notification to the candidate; declined and withdrawn are final, with no second application", async () => {
    const { companyId, jobId, members } = await openJob("RECRUITER");
    const candidate = await createCandidate(db);
    const { id } = await createJobApplication(db, candidate.id, jobId, input());

    expect((await setJobApplicationStatus(db, members.RECRUITER!, companyId, id, "SHORTLISTED")).status).toBe("SHORTLISTED");
    expect((await setJobApplicationStatus(db, members.RECRUITER!, companyId, id, "DECLINED")).status).toBe("DECLINED");
    const templates = (await db.notification.findMany({ where: { userId: candidate.id }, orderBy: { createdAt: "asc" }, select: { template: true, payload: true } })).map((n) => n.template);
    expect(templates).toEqual(["notifications.applicationShortlisted", "notifications.applicationDeclined"]);
    await expect(setJobApplicationStatus(db, members.RECRUITER!, companyId, id, "SHORTLISTED")).rejects.toMatchObject({ reason: "final" });
    await expect(withdrawJobApplication(db, candidate.id, id)).rejects.toMatchObject({ reason: "final" });

    const second = await createCandidate(db);
    const withdrawn = await createJobApplication(db, second.id, jobId, input());
    expect((await withdrawJobApplication(db, second.id, withdrawn.id)).status).toBe("WITHDRAWN");
    await expect(setJobApplicationStatus(db, members.RECRUITER!, companyId, withdrawn.id, "SHORTLISTED")).rejects.toMatchObject({ reason: "final" });
    await expect(createJobApplication(db, second.id, jobId, input())).rejects.toMatchObject({ reason: "duplicate" });
    // A candidate cannot withdraw someone else's application.
    await expect(withdrawJobApplication(db, candidate.id, withdrawn.id)).rejects.toMatchObject({ reason: "not_found" });
  });

  it("keeps the snapshot, consent record and status dates frozen, and enforces the transitions in the database", async () => {
    const { companyId, jobId } = await openJob();
    const candidate = await createCandidate(db);
    const { id } = await createJobApplication(db, candidate.id, jobId, input());

    await expect(db.jobApplication.update({ where: { id }, data: { fit: 99 } })).rejects.toThrow(/job_application_frozen/);
    await expect(db.jobApplication.update({ where: { id }, data: { consentShown: { fullName: "Changed" } } })).rejects.toThrow(/job_application_frozen/);
    await db.jobApplication.update({ where: { id }, data: { status: "VIEWED", viewedAt: new Date() } });
    await expect(db.jobApplication.update({ where: { id }, data: { viewedAt: new Date(Date.now() + 60_000) } })).rejects.toThrow(/job_application_frozen/);
    await expect(db.jobApplication.update({ where: { id }, data: { status: "SUBMITTED" } })).rejects.toThrow(/job_application_transition/);
    await expect(db.jobApplication.update({ where: { id }, data: { status: "SHORTLISTED" } })).rejects.toThrow(/job_applications_status_dates/);

    const other = await createCandidate(db);
    const base = { jobPostId: jobId, candidateUserId: other.id, fitVersion: "fit-v1", fitBreakdown: {}, consentedAt: new Date(), consentShown: {} };
    const elsewhere = await openJob();
    await expect(db.jobApplication.create({ data: { ...base, companyId: elsewhere.companyId, fit: 50 } })).rejects.toThrow(/job_application_company/);
    await expect(db.jobApplication.create({ data: { ...base, companyId, fit: 50, status: "SHORTLISTED", shortlistedAt: new Date() } })).rejects.toThrow(/job_application_transition/);
    await expect(db.jobApplication.create({ data: { ...base, companyId, fit: 101 } })).rejects.toThrow(/job_applications_fit/);
    await expect(db.jobApplication.create({ data: { ...base, companyId, fit: 50, fitVersion: "v1" } })).rejects.toThrow(/job_applications_fit/);
  });

  it("refuses accounts that are not active, and removes a candidate's applications when the account is deleted", async () => {
    const { jobId } = await openJob();
    const suspended = await createCandidate(db);
    await db.user.update({ where: { id: suspended.id }, data: { status: "SUSPENDED" } });
    await expect(createJobApplication(db, suspended.id, jobId, input())).rejects.toMatchObject({ reason: "candidate" });

    const leaving = await createCandidate(db);
    const subject = `user_${crypto.randomUUID()}`;
    await db.user.update({ where: { id: leaving.id }, data: { authSubject: subject } });
    await createJobApplication(db, leaving.id, jobId, input());
    await anonymizeIdentity(db, subject);
    expect(await db.jobApplication.count({ where: { candidateUserId: leaving.id } })).toBe(0);
  });
});
