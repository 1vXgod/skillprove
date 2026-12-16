# Assessments: creation, AI generation, taking and scoring

Milestone 6 covers **creating** assessments, by hand or with AI. Milestone 7 covers **taking** them: attempts, submissions, automatic scoring of objective questions, and verified scores with levels and medals. See [Taking and scoring](#taking-and-scoring-milestone-7).

## How it fits together

```mermaid
flowchart LR
  Web[Web editor] -->|POST generate| API
  API -->|202 + job ID| Web
  Web -. polls GET /ai/jobs/:id .-> API
  API --> Job[(AIJob)]
  API -->|after response| Runner[generateAssessment]
  Runner --> Provider[AiProvider: Gemini]
  Runner -->|Zod + checks| Draft[(Assessment draft)]
  Human[Author] -->|reviews, edits, publishes| Draft
```

- Generation returns **202 and a job ID at once**. The AI call runs after the response is sent (Next.js `after`), and clients poll. No browser request ever waits on the provider.
- This is **not a durable queue**. If the API process stops mid-job, the job is marked failed (`timeout`) the next time anyone reads it. A real worker is a later infrastructure decision.
- AI output only ever becomes a **draft**. Publishing is a separate request by a person, and every publication writes an `assessment.published` audit record in the same transaction.

## Data model (additive migration `20261105100000_assessment_generation`)

No existing column, enum, trigger or constraint changed. New nullable columns:

| Table | Added |
|---|---|
| `assessment_versions` | `assessment_type` (`KNOWLEDGE`, `PRACTICAL`, `SCENARIO_BASED`), `ai_job_id` |
| `assessment_questions` | `explanation`, `skill_id`, `difficulty`, `estimated_minutes` |
| `assessment_rubric_criteria` | `max_score`, `scoring_guidance`, `skill_id` |
| `ai_jobs` | `input` (≤16 KB), `assessment_id` |

Also: indexes on `ai_jobs(requested_by_id, created_at)` and `(company_id, created_at)` (the second replaces the old single-column index), CHECK constraints on the new columns, and a partial unique index allowing **one open draft per assessment**.

Existing statuses are kept: the prompt's PENDING/COMPLETED are `QUEUED`/`SUCCEEDED` here.

### Question kinds

The six author-facing kinds map onto the existing `QuestionType`, with a `kind` discriminator inside the JSON, validated by Zod on every read and write:

| Kind | `QuestionType` | `options` (candidate-facing) | `answerKey` (private) |
|---|---|---|---|
| `multiple_choice` | `SINGLE_CHOICE` | choices | correct choice |
| `multiple_select` | `MULTIPLE_CHOICE` | choices | correct choices |
| `true_false` | `SINGLE_CHOICE` | – | correct boolean |
| `short_answer` | `SHORT_TEXT` | – | expected criteria |
| `scenario` | `LONG_TEXT` | scenario text | expected criteria |
| `practical_task` | `LONG_TEXT` | requirements, deliverables | evaluation criteria |

Only objective kinds carry an `explanation`. `CODE` and `FILE_UPLOAD` are never produced, and nothing a candidate submits is ever executed.

Rubric criteria have no position column, so they are listed by `key`.

## Rules

- **Drafts are editable; published versions are not.** The database triggers from the core migration enforce this for versions, questions, skills, rubrics and criteria. Editing a published assessment means `POST /assessments/:id/draft`, which copies the latest version into version N+1.
- **Rubric weights total exactly 100** (compared in hundredths). The database checks again when a rubric is published.
- **Skill weights** are recomputed at publish from how many questions measure each skill. Every selected skill needs at least one question.
- **Content safety.** The prompt forbids sensitive personal questions, protected-characteristic criteria, certification claims, invented references and code execution. A pattern screen (`findUnsafeText`, English and Albanian) rejects generated text that asks for such details and blocks publishing hand-written text that does. It is a backstop, not a guarantee: a person reviews everything.
- **No scores.** Generated rubrics describe how answers are judged. Nothing here writes to `VerifiedSkillScore`, and unknown fields in AI output are dropped by the schemas.

## Permissions

| Action | Roles |
|---|---|
| Read assessments, rubric, versions, preview, jobs they started | any active member (`OWNER`, `ADMIN`, `RECRUITER`, `REVIEWER`, `VIEWER`) |
| Create, edit, generate, publish, restore, cancel/retry own jobs | `OWNER`, `ADMIN`, `RECRUITER` |
| Delete (soft) | `OWNER`, `ADMIN` |
| Read any company's assessments | platform `ADMIN`/`SUPER_ADMIN` (read only) |
| Read others' jobs in the company | `OWNER`, `ADMIN` |

Routes with an assessment ID but no company resolve the owner from the database, then run the usual membership check. A missing, deleted, foreign or platform-owned assessment all return the same 403.

## AI generation

- `packages/ai`: `AiProvider` (`generateJson`), `GeminiProvider`, prompt builders, `generateAssessment` / `regenerateQuestion`. Swap providers by changing `apps/api/src/lib/ai/provider.ts`.
- Output is parsed, validated with `generatedAssessmentSchema`, and checked against the request (question count, known skills, every skill covered, kinds fit the type, content safety). A rejected answer triggers a repair prompt that carries **problem codes only**, never the rejected content. Total provider calls per job are capped (`GENERATION_MAX_PROVIDER_ATTEMPTS`, default 3). Transient errors (timeout, 5xx, 429) back off briefly; permanent ones (bad key, blocked) stop at once.
- Limits (env, with defaults): 10 jobs per user and 40 per company per 24 hours (failed jobs count, since they may have spent tokens), 3 jobs running per company, 90 s per provider call, 2 manual retries per job, ≤30 questions, ≤8 skills, ≤1000 characters of extra instructions.
- **Idempotency.** `Idempotency-Key` (8–100 chars) is scoped to company and user. Same key and input returns the same job (`reused: true`); same key with different input is `409`. Without a header, an identical request within five minutes is treated as an accidental repeat.
- **Cancel.** A queued or running job can be cancelled. A result that arrives afterwards is discarded, but its token usage is recorded.
- **Secrets.** `GEMINI_API_KEY` is read only in the API, sent only as a request header, and never appears in errors, logs, job rows or responses. Provider messages are never copied anywhere: jobs store a stable code (`provider_timeout`, `invalid_output`, …) with fixed text.
- **Cost.** Input and output tokens are stored per job. `estimated_cost` is filled when `GEMINI_*_PRICE_PER_MILLION` are set; it is an estimate, not an invoice.

## Endpoints

All under `/api/v1`, all need a bearer token, all answer `{ success, data }` or `{ success: false, error }`. Request bodies are validated with `@skillprove/validation` schemas.

| Method and path | Role | Notes |
|---|---|---|
| `GET /companies/:companyId/assessments` | read | `?page&pageSize(≤50)&status` |
| `POST /companies/:companyId/assessments` | author | manual empty draft, 201 |
| `POST /companies/:companyId/assessments/generate` | author | 202 `{ job, reused }`, `Idempotency-Key`, 429 `RATE_LIMITED`, 503 without a provider key |
| `GET /assessments/:id` | read | author view with answer keys |
| `PUT /assessments/:id` | author | draft details, needs `expectedUpdatedAt`; 409 if stale or published |
| `DELETE /assessments/:id` | delete | soft delete |
| `POST /assessments/:id/draft` | author | new draft from latest version (201), or existing draft (200) |
| `GET /assessments/:id/preview` | read | candidate-facing view, no answers |
| `POST /assessments/:id/questions` | author | one question, 201 |
| `PUT` / `DELETE /assessments/:id/questions/:questionId` | author | |
| `PUT /assessments/:id/questions/reorder` | author | `{ questionIds }`, must list all |
| `POST /assessments/:id/questions/:questionId/regenerate` | author | 202 job; replaces the question in the open draft |
| `GET` / `PUT /assessments/:id/rubric` | read / author | weights total 100 |
| `GET /assessments/:id/versions` | read | newest first |
| `POST /assessments/:id/publish` | author | 400 with issue keys if not ready |
| `POST /assessments/:id/versions/:versionId/restore` | author | copies into a new draft; 409 if a draft is open |
| `GET /ai/jobs/:jobId` | requester or company admin | poll |
| `POST /ai/jobs/:jobId/retry` | requester or admin, authoring role | failed jobs only, capped |
| `POST /ai/jobs/:jobId/cancel` | same | |

Job responses contain only: id, status, assessment ID, retry count, error code, token counts and timestamps.

## Clients

- **Web** (`/assessments`): list with status filter chips; a wizard with a seven-step stepper (basics, skills, level and type, duration and size, AI or manual, review; step 7, save or publish, is the editor); generation progress as a stepper (queued, generating, ready) by polling; and the editor with a publish-readiness card, details, questions (add, edit, reorder, remove, regenerate), rubric, candidate preview and version history.
- **Mobile**: read-only for companies. List with status chips, details with status, versions and the generation job, and generation status. Company members create and edit on the website.
- **Both**: an assessment with questions that cannot be scored automatically shows a notice to its authors (see [Authoring notice](#authoring-notice)).

## Taking and scoring (Milestone 7)

### What a candidate can take

`GET /me/assessments` lists published versions of `PUBLIC`, undeleted assessments that have a published rubric, a `durationMinutes`, and **only objective questions** (multiple choice, true/false, multiple select). The rule is `takeableVersion()` in `packages/database/src/repositories/attempts.ts`; the list, starting, invitations (sending and starting) and the job feed all use it.

**Written questions (Milestone 13, slice 3)** are takeable only when the API's `WRITTEN_ANSWERS_TAKEABLE` is `"true"`. It is off by default and stays off until AI evaluation and human review are built (slices 4 and 5), so no answer waits with nothing to evaluate it. With it on, a version may also hold short answer and scenario questions, but only in a **company-owned** assessment, whose reviewers read the answers (decisions 1, 2 and 5). Practical tasks are never takeable. The database package reads the same variable at every call.

### Attempts

- **Profile required.** Starting needs a candidate profile; without one the API answers 409 `PROFILE_REQUIRED` and the apps ask the candidate to create one first.
- **Start is idempotent.** `POST /me/assessments/:id/attempts` returns 201 with a new attempt, or 200 with the one already in progress, so a repeated tap never uses another attempt. The apps ask for confirmation first: the timer starts now, and this uses 1 of N attempts.
- **Deadline, set by the server:** the start plus the version's `durationMinutes`. Publishing has required a duration since Milestone 6, and a version without one (older data) is not takeable, so there is no 24-hour default; `attemptTtlHours` is no longer read. Submissions get a 30-second grace period after the deadline (`SUBMISSION_GRACE_SECONDS`), on the server only; the apps show the exact deadline.
- **Attempts count.** Every attempt counts toward `maxAttempts`, including expired and abandoned ones, so nobody can look at the questions and then retake. The most recent completed attempt per assessment is the one that counts.
- **Order per attempt.** Questions, and the choices of each question, come in an order seeded by the attempt ID (`orderForAttempt` in `packages/assessment-engine`): the same on every reload of one attempt, different between attempts. IDs stay the same, so answers, drafts saved on the phone (keyed by position) and scoring are unchanged; the apps number questions by their place in the list. This stops position keys ("1-B, 2-A") from working for everyone, nothing more.
- **Answer keys never leave the server.** The attempt view includes questions only while it is in progress, without answers. Someone else's attempt is a 404, like a missing one.
- **Submit once.** A second submit is 409 `CONFLICT`; after the deadline plus grace, 409 `ATTEMPT_EXPIRED`. The body holds answers only; any other field, such as a score, is dropped by the schema.

### Written answers (Milestone 13, slice 3)

- **What the candidate sees:** a short answer question is `{prompt, maxChars}`; a scenario is `{scenario, prompt (the task), maxChars}`. Expected criteria never leave the server. Before starting, the confirmation (and, for invitations, the accept preview) says that written answers are evaluated by AI against fixed criteria and read by reviewers at the company. The preview's `shown.writtenAnswers: true` appears only for assessments with written questions, so other previews keep their fingerprint.
- **Length:** 1,500 characters for a short answer, 4,000 for a scenario (`WRITTEN_ANSWER_LIMITS`), counted by `writtenAnswerLength` in `packages/assessment-engine`: JavaScript string length after cleaning (Unicode NFC, invisible and control characters removed, trimmed), so "ë" counts 1 and most emoji 2. The apps' counters, the server and the AI evaluator use the same function. The text box stops input at the limit; the server refuses anything longer with 400 `BAD_REQUEST`, `fields: { <questionId>: "answerTooLong" }`, and never shortens an answer. Anything but text for a written question is `invalidAnswer`. The submit route accepts bodies up to 256K characters (other routes 64K).
- **Stored** cleaned (`cleanWrittenAnswer`) in the submission, which is the text the AI quotes from.
- **Empty or unanswered** (decision 13): a blank answer is dropped at submit, exactly like a question never answered. It counts as 0 for its skill, is scored by code, and goes to neither the AI nor a reviewer. The submit confirmation says how many written questions are unanswered and that they are scored 0 points.
- **Drafts.** Web: in `localStorage`, as before, saved a second after the last change and at once when the tab is hidden; if the browser refuses, the screen says answers are not being saved. Phone (decision 12): one JSON file per attempt in the app's private folder (`expo-file-system`, `attempt-drafts/<attemptId>.json`), written to a temporary file and moved over the old one, saved a second after the last change and at once when the app goes to the background. It is deleted on submit and when the attempt is over; drafts of attempts that are over (older than 2 days or unreadable) and leftover temporary files are removed when a take screen opens. A draft from the secure store (before this slice) is moved into a file once. The files are not encrypted by the app; they sit in its private folder under iOS's default file protection. There are no drafts on the server.
- **Scoring.** The automatic evaluation (`auto-v1`) scores only the objective questions (`scoreObjectivePart`), and only they feed verified scores (decision 4). An invited attempt with written questions does not freeze the invitation's result; slice 5 freezes it after review. An attempt with only written questions gets no automatic evaluation.
- **Result.** With written questions the state is `awaitingReview`, with `written: {questionCount, answeredCount}`, no percent and no skills, until review (slice 5). The screen says the answers are being evaluated by AI and checked by a person, that skills from the objective questions may already appear in the Skill Passport, and, for an invitation, that the company sees the result after the review. `companyName` names the inviting company.
- **Not yet:** the authoring notice still says such assessments cannot be taken; it changes with slice 5, when the switch is turned on.

### Scoring (`auto-v1`)

Scoring runs on the server after the submit response is sent, from the stored submission only, in one transaction that writes the evaluation, criterion scores, per-skill results (`evaluation_skill_results`) and the verified score through `recordVerifiedSkillScore`.

- **Per question:** right or wrong. Multiple select is all or nothing.
- **Per skill in one attempt:** the percentage of that skill's questions answered correctly. A rubric criterion linked to a skill gets that skill's percentage, any other the overall one; rubric weights do not change automatic scores.
- **Verified score per skill** (`calculateVerifiedSkillScore` in `packages/assessment-engine`): the average of the latest result per assessment, weighted by difficulty (Beginner 1, Intermediate 1.2, Advanced 1.4, Expert 1.6). **Confidence** is 5 per answered question across those results, capped at 100. Every calculation stores `formulaVersion: "auto-v1"` and its evidence, so old scores stay explainable if the formula changes.
- **Failures.** A permanent error (such as an unreadable question) is recorded as a `FAILED` evaluation and the result state is `failed`, with no retry. A temporary error records nothing and is retried.
- **Result.** `GET /me/attempts/:id/result` returns `state` (`pending`, `scored`, `failed`) with overall and per-skill percentages, never which answers were right. While `pending` the apps poll; a result still pending a minute after submit starts scoring again, at most once a minute per attempt.

Worked example (checked on an iPhone on 2026-11-26): JavaScript basics 60% (Beginner, 5 questions answered) and JavaScript intermediate 60% (Intermediate, 10 answered) give a score of (60 × 1 + 60 × 1.2) / 2.2 = 60 and confidence 5 × 15 = 75.

### Levels and medals

Shown only when confidence is at least 50 (`VERIFIED_LEVEL_MIN_CONFIDENCE`); below that the apps say "more assessments needed".

| Verified score | Level | Medal |
|---|---|---|
| 80 or more | Expert | Gold |
| 60–79 | Advanced | Silver |
| 40–59 | Intermediate | Bronze |
| below 40 | Beginner | none |

`skillMedal` in `packages/shared` draws the level as a medal, so the two never disagree. Medals are display only; nothing is stored. Outdated evidence draws the medal faded. Medals appear on the Skill Passport, Home, results, the owner's Profile, and in the privacy preview only when verified skills are shown to companies.

### Authoring notice

An assessment with any short-answer, scenario or practical question publishes normally but never appears to candidates, because automatic scoring covers only objective kinds. The web editor and the mobile assessment detail show a notice with the number of such questions, and the web publish confirmation adds that candidates still cannot take it until AI evaluation is available. `unscorableQuestionCount` in `packages/shared` uses the same rule as `takeableVersion`. Publishing stays allowed.

### Candidate endpoints

| Method and path | Notes |
|---|---|
| `GET /me/assessments` | takeable assessments |
| `POST /me/assessments/:assessmentId/attempts` | start: 201 new or 200 in progress; 409 `PROFILE_REQUIRED` or `ATTEMPTS_EXHAUSTED` |
| `GET /me/attempts/:attemptId` | own attempt; questions only while in progress |
| `POST /me/attempts/:attemptId/submit` | answers only; 409 `CONFLICT` or `ATTEMPT_EXPIRED` |
| `GET /me/attempts/:attemptId/result` | `pending`, `scored`, `failed` or `awaitingReview` |

Candidate clients: **Take** on mobile and web (list, confirmation, attempt with a timer, result with the Skill Passport level and medal per skill).

## Invitations (Milestone 12)

A company invites a candidate to one of its own published assessments; the candidate accepts or declines in the app. Rules and database checks: [database.md](database.md). Built in Milestone 12 slices 1 and 3 to 7; [STATUS.md](STATUS.md) has the summary.

**Who and whom.** Owners, admins and recruiters of a verified company invite, by profile ID, candidates who switched on "discoverable" and whose visibility reaches verified companies, the same rule as discovery. Anyone else (not discoverable, private, suspended, unknown, or one of the company's own active or suspended members) gets the same 404, however the company learned their ID, for example from an application; the database refuses it too (migration `20261207100000_invitation_not_own_members`). An invitation sent before the candidate joined the company stays and can finish normally; a removed member can be invited again.

**Limits.** Deadline 3 to 30 days (14 by default); optional passing score 0 to 100. One open invitation per candidate and assessment (`INVITATION_OPEN`); 30 days after a decline and 7 after an expiry (`INVITATION_WAIT`, with `error.details.waitUntil`: when inviting again becomes possible); at most 30 per company per rolling 24 hours, cancelled ones included (`RATE_LIMITED`).

**Accept preview and consent.** While pending, the candidate's invitation carries a preview: what the company will see once the attempt is scored (overall score, pass or fail only with a passing score, a level and medal per covered skill or "pending" below 50 confidence, never answers per question, and **how the test is run**: the question count and time limit, `shown.conditions`) and the **retake notice**: taking this assessment can replace the candidate's earlier verified result for the same skills (`assessmentInvitations.retakeNotice`, in the candidate's language). `previewId` is a fingerprint of all of it, notice included. Accepting sends `{ confirm: true, previewId }`; if anything changed since (including the language), `PREVIEW_CHANGED`. The consent record stores exactly that content, with the time.

**Statuses.** PENDING → ACCEPTED, DECLINED, EXPIRED or CANCELLED; ACCEPTED → COMPLETED (when the invited attempt is scored) or EXPIRED. The company can cancel only while pending (`INVITATION_FINAL` after); no wait follows a cancel. Starting before accepting is `INVITATION_NOT_ACCEPTED`; after the deadline `INVITATION_EXPIRED`; once used or closed `INVITATION_FINAL`. An invited attempt does not count toward `maxAttempts`, and its time limit never runs past the deadline.

**Expiry** is lazy, with no scheduled job: every read, invite, accept, decline, start and cancel first expires overdue invitations, in their own transaction (so the expiry stays even when the action is then refused), in one `UPDATE … RETURNING`, so the company is notified exactly once even when two requests expire the same invitation.

**Notifications** (in-app, type `ASSESSMENT_INVITATION`, IDs only): the candidate on a new invitation and on a cancel; the company's active owners, admins and recruiters on accept, decline, expiry and completion (`assessmentInvitationCompleted`, once, when the invited attempt is scored). The candidate is never told about an expiry. On the web, `companyAssessmentInvitation` opens the invitation (`/candidates/invitations/:id`, switching to that company). `myAssessmentInvitation` opens the invitation in the mobile app (slice 6); the web shows it without a link, since candidates answer invitations in the app.

**How to demo invitations.** Use two accounts. The company side is one account that is a member of SkillProve Demo (`DEMO_MEMBER_EMAIL` in the demo seed makes it an `ADMIN`; see [database.md](database.md)), on the web. The candidate side must be a **second account that is not a member** of SkillProve Demo, signed in on the phone, with a candidate profile set to discoverable and visible to verified companies. One account can't play both sides: a company never sees or invites its own members. Then invite from Candidates → Discover on the web, and accept, take and submit on the phone; the result appears under Candidates → Invitations. The demo seed also adds invitations at every status for the demo candidates, for looking at the screens without taking a test.

| Method and path | Who |
|---|---|
| `GET` / `POST /companies/:id/assessment-invitations` (`assessmentId`, `status`, `profileId`: one candidate, only while the company can see them, otherwise empty) | owners, admins and recruiters of a verified company |
| `GET /companies/:id/assessment-invitations/:invitationId` (with the consent date and the result) | owners, admins and recruiters of a verified company |
| `POST /companies/:id/assessment-invitations/:invitationId/cancel` | owners, admins and recruiters of a verified company |
| `GET /me/assessment-invitations` | the candidate |
| `GET /me/assessment-invitations/:invitationId` (with the preview while pending) | the candidate |
| `POST /me/assessment-invitations/:invitationId/accept`, `/decline`, `/start` | the candidate |

**Results for the company** (slice 4). The result is frozen when the invited attempt is scored (overall score, pass or fail, and a level and medal or "pending" per covered skill) and never recomputed, so a later retake does not change it; the database refuses any change to a completed invitation or to a stored consent. Before completion `result` is null at every status. Both the list and the detail pass the result through one consent guard, `consentedResult` in `apps/api/src/lib/invitations.ts`: a part appears only if the stored consent record set it to `true` (and a skill only if the consent listed it); the list carries just the score and pass/fail. Nothing from the attempt itself is returned: no attempt ID, questions, answers or evidence. The detail also carries `conditions` (question count and time limit of the invited version) for "how this score was produced"; it describes the company's own test, not the candidate, so it is not behind the consent guard, and the candidate's preview states it. Reading a completed result is audited as `assessment_invitation.result_viewed` (IDs only, never shown to the candidate), at most once per reader, invitation and UTC day.

**Web: Candidates** (slice 5). A "Candidates" section for owners, admins and recruiters of the current company (reviewers and viewers get no menu entry, and a "no access" message if they open it), with three tabs. An unverified company sees a prompt to get verified on every tab, and no search is made.
- **Discover** (`/candidates`): filters (skills, verified only, city, work mode, employment type, availability) kept in the address, so back, reload and a shared link keep them; on narrow screens they open in a full-screen sheet. Optionally ranked by live fit for one of the company's jobs. Says when the API capped the ranked set, and when the search limit is reached.
- **One candidate** (`/candidates/:profileId`): the profile as verified companies see it, the live fit for a chosen job, save, invite, and this company's earlier invitations for them (the list endpoint's `profileId` filter). A candidate the company may not see gives one neutral message.
- **Saved** (`/candidates/saved`): the private shortlist; the API leaves out anyone the company can no longer see.
- **Invite dialog**: one of the company's published assessments, 3 to 30 days (14 by default, with the date), an optional passing score, and what the candidate will be asked to share. Checked with the API's own schema before sending; INVITATION_OPEN, INVITATION_WAIT (with its date), RATE_LIMITED and 404 are each explained.
- Known limit: the invite dialog lists up to 50 published assessments (the API's largest page), the most recent first.
- **Invitations** (`/candidates/invitations`, `/:invitationId`): status and assessment filters, "Hidden profile" when the API returns no name, the compact consented result, cancel while pending (INVITATION_FINAL refreshes and says so). The detail shows the timeline and, once completed, only the consented parts of the frozen result, with "pending" skills explained, and says that answers are never shared and that views are logged. Under the result, **How this score was produced**: taken online on the candidate's own device, unsupervised, N questions in M minutes, scored automatically, one attempt through this invitation, and that it shows what the candidate achieved under these conditions, not that they worked unaided, so confirm it in an interview.

**Mobile: the candidate's invitations** (slice 6). Reached from "what to do next" on Home, from notifications, and from "Assessment invitations (n)" on Profile (n counts the ones that still need the candidate).
- **What to do next** gets `assessmentInvitation` items (at most two, soonest deadline first) right after an attempt in progress, and "Continue" now also covers an invited attempt in progress. The web shows the same item without a link.
- **List** (`/invitations`): waiting ones first, then accepted, then the rest, with the deadline or the date received.
- **Invitation** (`/invitations/detail`): while pending, the preview built only from the API's `preview.content` (score, pass or fail only with a passing score, a level and medal or "pending" per listed skill, how the test is run, answers never shared), the retake notice in its own highlighted box, then Accept (a confirmation, then the `previewId`) or Decline (a confirmation; the company may invite again after 30 days). Once accepted, Start or Continue the usual take flow; after submit, "the result is being prepared"; then one sentence per final state. PREVIEW_CHANGED, INVITATION_EXPIRED, INVITATION_FINAL and INVITATION_NOT_ACCEPTED refresh the screen with the reason.
- The API adds `attempt: { id, status } | null` to the candidate's invitations and `invitation: { id, companyName } | null` to the candidate's attempt, so the take screen says "For {company}" and returns to the invitation.

## AI evaluation of written answers (Milestone 13)

Slice 2 built the evaluator as library code in `packages/ai` (`evaluate.ts`, `evaluation-prompt.ts`). Nothing calls it yet: the pipeline that runs it after submit is slice 4, and every judgement is reviewed by a person (slice 5).

- **One call per question.** The model judges each expected criterion as `MET`, `PARTLY` or `NOT_MET`, with a short rationale for the reviewer and a quote from the answer. It never gives a number: `writtenQuestionScore` in `packages/assessment-engine` turns judgements into scores.
- **The answer is data.** The system prompt holds every rule and never contains answer text. The answer is cleaned (NFC, invisible and control characters removed), JSON-encoded, and placed between `<<ANSWER_DATA nonce=…>>` markers with a random nonce per call, so it cannot close its block or pose as a field. The prompt carries no candidate identity, company or score. Text in the answer that tries to instruct the grader earns nothing and sets `injectionSuspected`, which reviewers will see.
- **Output** is checked with `writtenEvaluationOutputSchema` (`packages/validation`, strict: extra fields such as a score are refused), then: exactly one entry per criterion, a quote for every `MET` and `PARTLY`, and every quote found in the answer.
- **Quote check** (`findQuote` in `packages/assessment-engine`): the quote must appear in the answer after both are normalised the same way (NFC, curly quotes and dashes made plain, whitespace runs collapsed). Case must match; paraphrases and joined pieces fail. The stored excerpt is the answer's own text.
- **Validate and repair:** one repair call that lists problem codes only, never the rejected output. A second rejection fails the run with `invalid_output`, or `quote_mismatch` when only quotes were wrong. Transient provider errors are retried, at most 3 calls in all. Empty and over-long answers are refused before any call (`empty_answer`, `answer_too_long`). Failed runs keep their token usage.
- **Pinned settings** (`WRITTEN_EVAL_SETTINGS`, prompt version `written-v1`): temperature 0, no fallback model, 60 seconds per call. The model is `GEMINI_EVAL_MODEL` (default `gemini-3.8-flash`, listed as stable in Google's model list on 2026-12-16), separate from the generation model so changing one never changes grading. Change `WRITTEN_EVAL_PROMPT_VERSION` whenever the prompt or settings change.
- **Cost estimates** use $1.50 per million input tokens and $7.50 per million output tokens (thinking included): Google's paid-tier prices for `gemini-3.8-flash` **from 1 January 2027** ([pricing page](https://aistudio.google.com/docs/pricing), checked 2026-12-16). Until 31 December 2026 the real price is half that ($0.75 and $3.75), so estimates made before then are high on purpose. The prices are the defaults of `GEMINI_INPUT_PRICE_PER_MILLION` and `GEMINI_OUTPUT_PRICE_PER_MILLION` in `apps/api/src/lib/env.ts` (also shown in `apps/api/.env.example`); an env value overrides them. Update both, and this line, whenever the pinned model or Google's price changes. Estimates are for limits and display, not invoices.
- **Agreement script** (pilot check, never in CI): `packages/ai/agreement/cases.json` holds 30 invented cases, 15 in Albanian, 6 of them injection attempts, each with a human judgement and a note on why. Cases marked `reviewFor` are reviewed by the product owner before the set counts. Run with `pnpm --filter @skillprove/ai agreement -- --i-understand-this-calls-gemini`, with `GEMINI_API_KEY` and `GEMINI_EVAL_MODEL` in the environment; it calls the paid API, prints a summary and writes the report outside the repo. It reports exact agreement, linearly weighted kappa (overall and per language), injection cases the AI over-credited or did not flag, failed runs and tokens. The first bar is weighted kappa of at least 0.6 with no over-credited injection case: a sanity check on a small set, not proof of accuracy. It has been tested only with the mock.

## Known limitations

- Generation runs in the API process, not a worker; a crash leaves a job to be failed as stale.
- Real Gemini output has **not been exercised**: tests use a deterministic mock, and the adapter is tested against a fake `fetch`. Verify with a real key before relying on it.
- Skill weights on a draft are placeholders (equal) until publish.
- Rubric criteria are ordered by key.
- Content screening is pattern-based and can miss things or flag harmless text.
- Manual phone checks were done on an iPhone (iOS, Expo Go). Android was not exercised.
- Assessments with short-answer, scenario or practical questions can be published but **cannot be taken** while `WRITTEN_ANSWERS_TAKEABLE` is off, which it stays until AI evaluation and human review are built (Milestone 13, slices 4 and 5). Practical tasks are never takeable.
- Companies cannot see attempts or results yet (applicants in Milestone 10, invited candidates in Milestone 12).
