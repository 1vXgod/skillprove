# Assessment integrity

How far can a company trust that a SkillProve verified score is real, meaning the candidate earned it without AI help or a shared answer key? This document is an honest answer, written in December 2026 after Milestone 12 slice 5. It describes what the code does today, what no unsupervised online test can prevent, the options we have, and what we recommend for the course timeline.

## 1. How attempts work today

All references are to the current code.

| Area | What happens | Where |
|---|---|---|
| What can be taken | Only published versions whose questions are all objective (multiple choice, multiple select, true/false) with a published rubric. Written kinds (`short_answer`, `scenario`, `practical_task`) can be published but not taken until Milestone 13. | `takeableVersion` in `packages/database/src/repositories/attempts.ts` |
| Question selection | None. Every attempt gets **every** question of the version, at most 30 (`ASSESSMENT_LIMITS.maxQuestions`). | `getCandidateAttempt` (`questions: { orderBy: { position: "asc" } }`) |
| Question order | Fixed by `position`, the same for every candidate and every attempt. | `getCandidateAttempt` |
| Answer order | Fixed, as the author stored the choices. Choice IDs (`A`, `B`, ...) are the same for everyone. | `toAttemptQuestion` |
| Time limit | One deadline per attempt: `durationMinutes` (5 to 240) if set, else `attemptTtlHours`, else **24 hours** (`DEFAULT_ATTEMPT_HOURS`). The database refuses submissions after deadline plus `SUBMISSION_GRACE_SECONDS` (30). There is no per-question time limit. | `attemptDeadline`, `toCutoff`, submission trigger |
| Attempt limit | `maxAttempts` per version (default **1**). Every started attempt counts, including expired and abandoned ones, so starting just to see the questions uses up an attempt. A double tap returns the same open attempt. | `startAttempt` |
| Cooldown | None between public attempts. Invitations do have waits: one open invitation per candidate and assessment, and a wait before inviting again (`waitEnds`). | `startAttempt`, `createAssessmentInvitation` |
| Invited attempts | Separate from public ones: they don't use up public attempts and each invitation allows exactly one. A company can invite to any of its own published assessments, public ones included. | `startAttempt`, `assessment-invitations.ts` |
| What is stored | The attempt's `startedAt`, `expiresAt` (cutoff), `submittedAt`, and one `AssessmentSubmission` holding all answers keyed by question ID. **No per-answer timestamps, no time per question, no device or IP data, no answer-change history.** Draft answers stay on the phone until submit (`apps/mobile/src/lib/attempt-store.ts`). | `submitAttempt`, schema `AssessmentAttempt`, `AssessmentSubmission` |
| Scoring | Server-side only, from the stored submission. Nothing the client sends can reach a score directly. | `scoreObjectiveAttempt` (`packages/assessment-engine/src/scoring.ts`), `attempt-scoring.ts` |
| What the candidate learns | Overall and per-skill percentages only, never which questions were right. Queries never read answer keys or explanations. | `getAttemptResult`, comment at the top of `attempts.ts` |
| Verified score | Formula `auto-v1`: a difficulty-weighted average of per-skill percentages. Only the **latest** evaluation per assessment counts, so a retake replaces the earlier one. Confidence adds 5 per answered question, capped at 100. A level and medal are shown only from confidence 50 (`VERIFIED_LEVEL_MIN_CONFIDENCE`), which takes about 10 answered questions on that skill. | `calculateVerifiedSkillScore` (`verified-formula.ts`), `verified-score.ts` |
| Company result | Frozen at completion from the candidate's consent. Later retakes don't change it, and answers per question are never shared. | Milestone 12 slices 3 and 4 |

### What already makes cheating harder

- **No answer feedback.** Candidates never learn which answers were right, so an answer key can't be built from one's own results. Someone has to work it out separately.
- **Attempts are scarce.** One attempt by default, and starting one counts. "Look first, take later" costs the attempt.
- **Deadlines are enforced by the database**, not just the app, with a short grace period.
- **Scores come only from the server**, from stored answers, through `recordVerifiedSkillScore`. No candidate-facing endpoint can write one.
- **Confidence is honest about thin evidence.** A skill measured by 3 questions shows "pending" instead of a level.
- **The company's result is frozen**, so a later, better or worse public retake can't change what an inviting company saw.

### Gaps

1. **Same questions, same order, same choice letters for everyone.** One person can write "1-B, 2-A, 3-C..." and share it, and it works for every later candidate. This is the biggest gap.
2. **No pool.** A version is its question set. With at most 30 questions, all served every time, the whole bank is exposed after one attempt.
3. **Long or missing time limits.** Without `durationMinutes` an attempt is open for 24 hours, which is enough to look everything up or paste it into an AI chat.
4. **No timing data.** We can't tell a 40-second, 30-question attempt from a careful 25-minute one, so even obvious anomalies are invisible.
5. **Questions repeat across contexts.** A candidate can take a public assessment and later get invited to the same one, or to one built from the same questions (the demo screening reuses public questions). The invited attempt is then done with known questions.
6. **Objective questions are the easiest kind for AI.** A current AI model answers most factual multiple-choice questions correctly. Our only takeable question kinds are exactly the ones AI handles best.
7. **The latest attempt replaces earlier ones.** With `maxAttempts > 1`, a candidate can practise on the first attempt and keep only the last.

## 2. What cannot be prevented

On an unsupervised online test, taken on the candidate's own device, we cannot stop:

- another person taking the test for the candidate (no identity check at the moment of the test);
- the candidate using a second device, an AI assistant or a friend;
- questions being remembered and shared after an attempt.

Webcam proctoring, screen recording and lockdown browsers reduce this only partly, are easy to get around with a second device, and bring heavy privacy costs (see section 3). They aren't proportionate for a student project or for our first market.

So "verified" must **not** claim that the candidate worked alone or without help. What it can honestly claim:

> **Verified** means the score was produced by SkillProve under recorded conditions (a published assessment version, a time limit, an attempt limit, scored by the server), not entered by the candidate. It says how much evidence there is (confidence). It doesn't prove the candidate worked unaided. Companies should treat it as a strong screening signal, to be confirmed in an interview.

That is the same honesty standard as a take-home task or an online certificate, and better than a self-reported skill, which is the comparison that matters to a company.

## 3. Options

Cost: S is about a day, M a few days, L a week or more. "Helps" is how much it raises the cost of cheating, not a guarantee.

### 3.1 Shuffle question and answer order per attempt

Order questions and choices by a seed derived from the attempt ID, so the order is stable on reload but differs between candidates. Choice IDs stay the same internally, so scoring is unchanged. Only the displayed letters and positions change.

- **Cost:** S. A deterministic shuffle in `toAttemptQuestion` and `getCandidateAttempt`, a test, and no schema change. Draft answers are keyed by question and choice ID, so they survive.
- **Privacy:** none.
- **Helps:** kills position keys ("1-B, 2-A"). It doesn't stop a key written as question text and answer text, or AI. A good first step.
- **When:** M12 or M13. Cheapest real improvement.

### 3.2 Question pools: serve a sample per attempt

Let a version hold a larger bank (say 60 to 90 questions) and serve a stratified sample per attempt (for example 20, keeping each skill's share), storing which questions were served.

- **Is the pool large enough today?** No. Today the pool *is* the test: at most 30 questions, all served. Pools need a new `questionsPerAttempt` setting, a table or column recording each attempt's served questions, per-skill sampling, a higher `maxQuestions` for banks, and scoring and readiness changes. Every question still needs human review, and AI generation makes drafting a bank cheap, but not the review.
- **Cost:** L (schema migration, sampling, scoring, review UI for large banks).
- **Privacy:** none.
- **Helps:** a lot against shared keys once the bank is about 3 times the served count. A shared key then covers only part of any one attempt. Doesn't help against AI.
- **When:** later (after M13).

### 3.3 Required, shorter time limits

Require `durationMinutes` for anything that produces a verified score (no 24-hour default), and suggest about 60 to 90 seconds per objective question.

- **Cost:** S (readiness rule plus authoring hint; existing published versions are unaffected).
- **Privacy:** none.
- **Helps:** moderately. Looking everything up or asking AI for every question becomes harder, but not impossible.
- **When:** M12 or M13.

### 3.4 Per-question time limits

Each question gets its own timer, served one at a time.

- **Cost:** M to L. It needs server-side serving per question (otherwise the timer only lives in the app), a "next question" endpoint and no going back.
- **Privacy:** low.
- **Helps:** somewhat more than 3.3, but it hurts accessibility (slow readers, second-language candidates; our market is bilingual) and adds stress. It needs an accommodation process.
- **When:** later, if at all. 3.3 gets most of the benefit at much lower cost.

### 3.5 Timing and behaviour signals, as flags for review

Record server-side when each answer was saved (via an autosave endpoint), and possibly app-reported focus loss. Flag patterns such as a whole attempt in a fraction of the expected time, many answers in the same second, or long absences followed by bursts.

- **Cost:** M. An autosave endpoint, a timestamp table, flag rules, and a place for a person to see flags.
- **Privacy/GDPR:** real. This is behavioural data used about people in a recruitment context, so it is profiling.
  - It needs a stated purpose, data minimisation (timestamps only, no keystrokes or screen content), a retention limit, and a mention in the privacy notice.
  - Under GDPR Article 22 (and Kosovo's GDPR-aligned data protection law) **a flag must never by itself lower a score or block a candidate**. A person decides, and the candidate can explain.
  - App-reported signals (focus loss) are easy to fake and catch innocent things like a notification, so they are weak.
- **Helps:** catches the careless, deters some others. Never proof.
- **When:** server-side answer timestamps are a reasonable M13 addition. Flag rules and review are later.

### 3.6 Cooldown between attempts, and counting every attempt

Add a wait (for example 14 days) between public attempts of the same assessment, and consider how retakes count (latest only today).

- **Cost:** S (a check in `startAttempt`, mirroring the invitation wait).
- **Privacy:** none.
- **Helps:** a little against practise-then-retake when `maxAttempts > 1`. The default of 1 already covers most of it.
- **When:** M13 or later. Low priority.

### 3.7 Applied and scenario questions

Ask questions that need reasoning about a specific situation ("this function returns X on input Y; why?", "given this schema and request, which index helps?") instead of recall. Stronger still is asking candidates to explain a choice in a sentence or two.

- **Cost:** M, mostly authoring and prompt changes to the generator, which already supports `scenario` and `practical_task`.
- **Privacy:** none.
- **Helps:** moderately against shared keys (harder to memorise, easy to vary). Only somewhat against AI: modern models handle many scenarios too. Its real value is that the score measures applied skill, which is what companies want.
- **When:** M13, together with AI evaluation.

### 3.8 AI evaluation of written answers (Milestone 13)

M13 makes `short_answer`, `scenario` and `practical_task` takeable, evaluated by AI against the rubric, with human review.

- **Fit with integrity:** written answers are harder to share as a key, and evaluation can note answers that look pasted or generic. But **AI-written answers are hard to detect reliably**, and AI-text detectors have high false-positive rates, especially for non-native writers. **We should not run AI-text detection or use it to penalise anyone.**
- **What helps:** questions tied to the candidate's own reasoning, short answers under a time limit, and human review of borderline cases.
- **Privacy/GDPR:** written answers are personal data; they are already erasable (`contentErasedAt`). AI evaluation is automated processing in recruitment, so the human-review step and an explanation of how the score was produced are required, not optional.
- **When:** M13 (already planned).

### 3.9 "How this score was produced" in the company's result view

A short, fixed note on every result and verified skill a company sees, for example:

> Taken online on the candidate's own device, unsupervised. 20 questions in 30 minutes, scored automatically by SkillProve. Attempt 1 of 1. Confidence 100. This shows what the candidate could do under these conditions; confirm it in an interview.

- **Cost:** S to M (the data exists: duration, question count, attempt number, confidence; plus text in both languages).
- **Privacy:** none new. It's about the test, not the person.
- **Helps:** doesn't prevent anything, but it **sets the right expectation**, which protects companies, candidates and us. It is the most important item for honesty.
- **When:** M12 or M13.

### 3.10 Suggested follow-up interview questions

For each skill on a result, offer a few questions a company can ask in the interview to confirm the score, generated from the assessment's skills and topics (not its actual questions), and reviewed like other AI content.

- **Cost:** M (generation prompt, review, a panel in the result view).
- **Privacy:** none.
- **Helps:** a lot in practice. It turns "the test might be gamed" into "and here is how to check in 10 minutes", and it fits the "strong signal, confirm in interview" claim.
- **When:** M13 (it reuses the AI pipeline) or right after.

### 3.11 Not recommended

- **Webcam or screen proctoring, face matching:** biometric data is special-category data under GDPR Article 9. It needs a data protection impact assessment, is easy to get around with a second device, is costly, and is disproportionate here.
- **AI-text detection:** unreliable, biased against non-native writers, and it would penalise innocent people.
- **Lockdown browsers:** not possible on a phone app without extra hardware assumptions, and trivially bypassed with a second device.

## 4. Recommendation for the course timeline

**Status (December 2026):** items 1 to 3 are done, plus a line in the candidate's accept preview saying the company also sees how the test was run. Item 3 covers company invitation results; verified skills elsewhere don't carry the note yet. Publishing already required a duration, so item 2 closed the remaining gap: versions without one are no longer takeable. Section 1 describes the code before these changes.

A small set that is cheap, changes nothing about privacy, and makes the claim honest:

| # | Item | Milestone | Cost |
|---|---|---|---|
| 1 | Shuffle question and choice order per attempt (3.1) | M13, start | S |
| 2 | Require `durationMinutes` for takeable assessments; no 24-hour default (3.3) | M13, start | S |
| 3 | "How this score was produced" note on company results and verified skills (3.9) | M13 | S to M |
| 4 | Server-side answer timestamps, stored for later review only; no automatic flags (3.5, partial) | M13, if time allows | M |
| 5 | Applied and scenario questions with AI evaluation and human review, no AI-text detection (3.7, 3.8) | M13, as planned | – |
| 6 | Follow-up interview questions (3.10) | M13 or right after | M |

Later: question pools (3.2), flag rules and review (3.5), cooldowns (3.6), per-question timers (3.4).

**Claim to a professor:**

> SkillProve doesn't claim to prevent cheating in unsupervised online tests; no such system can. It produces scores under recorded, server-enforced conditions, with a confidence measure based on the amount of evidence and no answer feedback. It reduces the easy forms of cheating (shared position keys, unlimited time, practise-then-retake) at almost no privacy cost. It is transparent with companies about how each score was produced, and it supports them in confirming the score in an interview. We deliberately rejected proctoring and AI-text detection on privacy and fairness grounds.

**Claim to companies:**

> A verified score was earned in a SkillProve assessment under a time and attempt limit and scored automatically, not self-reported. It's a strong screening signal with a stated confidence. Like any online test, it doesn't prove the candidate worked alone, so confirm it in an interview; we suggest questions to ask.
