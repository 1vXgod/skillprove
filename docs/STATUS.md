# SkillProve: real status

The single place that shows what is built, compared with the long-term [vision](VISION.md). Audited against the code on 2026-11-25 (branch `milestone-6-assessment-generation`), and updated the same day with the CI #6 result. Updated on 2026-11-28 for Milestone 7 slices 14 and 17–19, the design restyle (steps 1–5) and skill medals. Updated on 2026-11-29 for Milestone 8 (company onboarding, PRs #49–#58, each merged after CI passed). Updated on 2026-12-16 for Milestone 12 (discovery and invitations, PRs #91–#98, plus the integrity quick wins in #99–#100). Updated on 2026-12-22 with the [beta readiness decisions](#beta-readiness-decisions-2026-12-22) and a correction pass: rows that still said ❌ or "Milestone 7" for things built since (company registration, taking and finishing assessments, results, saved candidates, passing scores and others) now match the code and the milestone summaries below. Rows not mentioned in those updates still describe 2026-11-25.

## What SkillProve is

SkillProve helps people prove their skills instead of only claiming them. A candidate builds a professional profile and a Skill Passport that keeps self-reported skills apart from skills verified by assessments. Companies create skill assessments, by hand or with AI help, and candidates take them on their phone or on the web. Results are scored against fixed criteria and stored as verified scores that nobody can edit by hand, not even the candidate. Companies can then compare candidates on what they have shown they can do, and profiles stay private unless the candidate chooses otherwise. It starts in Kosovo, in Albanian and English.

## How to read this

| Mark | Meaning |
|---|---|
| ✅ | Done: built, and covered by tests that ran and passed |
| 🔄 | Partial: some of it exists, or it is built but its tests have not run yet ("unverified") |
| 🗄️ | Data only: tables exist, but no endpoint or screen uses them |
| ❌ | Not built |
| ❓ | Could not verify from the code |

**Tests:** CI #6 (the merge run of PR #3, 2026-11-25) passed everything: `@skillprove/database` 123/123 and `@skillprove/api` 105/105 with **0 skipped**, plus `db:migrate:deploy`, the production build and the browser tests (`test:e2e`). Locally, without a test database, the 137 database and route tests are still skipped; they count because CI ran them. Mobile screens have no automated tests. Mobile rows marked ✅ combine the API tests in CI with a full check by hand on an iPhone (iOS, Expo Go) on 2026-11-25 (sign-in, profile, Skill Passport, privacy and preview). Every manual phone check in this file was done on that iPhone; Android has not been verified.

**Dev database:** on 2026-11-25 the development database (Neon `main`) was found two migrations behind (`20261104120000_candidate_interests_technologies`, `20261105100000_assessment_generation`). That made the Profile tab fail with a 500 on web and mobile. Both were applied with `pnpm db:migrate:deploy`, and `migrate status` now reports the schema up to date.

## The core loop

| Step | Works today? |
|---|---|
| 1. Company creates an assessment | ✅ Built and tested in CI #6 (web wizard, editor, AI generation with a mock provider, publish). Since Milestone 8, any user with a verified email can create a company on the web and invite a team |
| 2. Company invites a candidate | ✅ Milestone 12: a verified company finds discoverable candidates (never its own members) and invites them to one of its published assessments, with a deadline and an optional passing score; the candidate accepts in the app after a preview of exactly what the company will see. Only fully objective assessments can be taken until Milestone 13 |
| 3. Candidate takes the assessment | ✅ Milestone 7 slices 5–8, 13–14 and 17–18: published, fully objective `PUBLIC` assessments can be browsed and taken on mobile and web, with a server-side time limit. Assessments with short-answer, scenario or practical questions cannot be taken yet; their authors see a notice saying so (slice 20) |
| 4. Evaluation | ✅ Automatic only, for multiple choice, true/false and multiple select (slices 1–2, 9–10). AI-assisted evaluation with human review is Milestone 13 |
| 5. Verified score appears in the Skill Passport | ✅ Scoring writes verified scores through `recordVerifiedSkillScore`; the result screens and Skill Passport show them with a level and, from confidence 50, a medal. Checked on an iPhone and on the web |
| 6. Company reviews and compares | 🔄 For **applicants** (Milestone 10): what each applicant shared and the dated fit, shortlist or decline. For **invited candidates** (Milestone 12): the result frozen at completion, only the parts the candidate consented to show, with "how this score was produced". Both on the web. No side-by-side comparison yet |

**The loop works end to end** since Milestone 12, for fully objective assessments: a company creates an assessment, invites a discoverable candidate, the candidate takes it on the phone or the web, it is scored automatically, the verified score reaches the Skill Passport, and the company sees the consented result. Written answers (short answer, scenario, practical task) need Milestone 13, and comparing candidates side by side is not built. **So far the loop has run only in development:** the API on a laptop, the app in Expo Go on an iPhone. Hosting for a closed test and an Android build were decided on 2026-12-22 but are not set up yet (next section).

## Beta readiness decisions (2026-12-22)

The course asked for the core loop on a real phone with real data, the API online, an internal-test Android build, a public privacy page, a Google Play developer account and 12 testers. The deadlines were 16 December (closed test) and 23 December (beta); neither was met on time. Decided on 2026-12-22:

| # | Question | Decision |
|---|---|---|
| 1 | Android builds | **EAS builds** replace "Mobile uses Expo Go for now" ([decision 12](decisions/README.md#12-mobile-uses-eas-builds-for-testers-replaces-10)). A `preview` profile makes an APK to install directly, a `production` profile an AAB for Google Play (`apps/mobile/eas.json`). Version `0.1.0`, `versionCode` 1, raised by hand for every upload |
| 2 | Hosting | **Vercel Hobby** for the API and the web, two projects. Fluid compute allows 300 seconds per function on Hobby, which covers every route's `maxDuration` (300, 120 and 300) |
| 3 | Production database | A **new, empty Neon project**, not a branch of the development database (a branch would copy its demo and test data). `migrate deploy`, then the skill catalogue |
| 4 | Sign-in | Clerk's **development instance** of a **separate Clerk application** (`SkillProve Beta`), so local development and the closed test never share accounts or webhook events ([hosting.md](hosting.md#6-clerk-development-instance)). A production instance needs a domain we own; later |
| 5 | Account deletion | **By email during the beta** (decided 2026-12-23): users write to the support address, and we delete the user in Clerk, whose `user.deleted` event already anonymizes the account ([hosting.md](hosting.md#deletion-requests-by-email-beta)). Clerk's account portal (self-service deletion) comes later, once it is switched on and checked end to end ([hosting.md](hosting.md#account-deletion-check-clerk)); the pages and app text then change to describe it |
| 6 | AI in production | **`GEMINI_API_KEY` unset**: AI generation answers 503 and assessments are written by hand. Written questions stay off (`WRITTEN_ANSWERS_TAKEABLE=false`) |

**Done in this change (nothing hosted, built or run against a database):**
- `apps/mobile/eas.json` and the app version.
- The production setup runbook in [hosting.md](hosting.md), including how to generate `RATE_LIMIT_HASH_KEY` and the Clerk deletion check.
- `pnpm db:seed:platform` ([database.md](database.md#platform-assessments-production)): six platform-owned public assessments for production, with no company, users or applications. It runs only with an explicit `--confirm-host`. Unit tests ran; its database test runs in CI only.
- The landing page's company section says what companies can do now instead of "coming soon", in English and Albanian (the Albanian wording is waiting for review).

**Still open (to decide with Albion):**
- Whose Google Play account (USD 25 and an identity check).
- How the first platform administrator is created in production and how a company gets verified there (`db:verify-company` refuses production by design).
- Which real company sees the results.
- How the remaining work is split between the two of us.

**Done on 2026-12-23 (branch `privacy-pages`, not hosted):**
- Public pages `/privacy` and `/delete-account` on the web, in Albanian and English. They state who runs SkillProve (a course project at "Isa Boletini" University in Mitrovica by Arlind Jashari and Albion Hasani), the support address `skillprove-support@widecode.site`, the services the beta uses (Clerk, Neon in Frankfurt, Vercel, and Google for people who choose Google sign-in), the minimum age of 18, and that scores and audit records are kept without a name or email with no set end date. The address and the pages' date are in `packages/shared/src/legal.ts`.
- The account screens (web Account, mobile Settings) say to email that address to delete the whole account, and that deleting only the candidate profile keeps the account, skills and verified results.
- A "Privacy policy" link on the landing page footer, the sign-in and sign-up pages, and web Account settings.
- Browser tests in `apps/web/e2e/legal.spec.ts`; a unit test keeps both pages outside the proxy's protected routes.

**Not built yet:**
- The Android build itself.
- Any production setup.

**Account deletion follow-ups (found 2026-12-23 by comparing the pages with `anonymizeIdentity`):**
- **Team invitations:** `anonymizeIdentity` leaves `company_invitations` rows untouched, so an invitation to a company team keeps the email address the company typed. Delete or blank them there. Until then the privacy and deletion pages say so.
- **Before written questions go live:** Milestone 13 step 4 must make `anonymizeIdentity` erase the answer quotes in `evaluation_answer_judgements.excerpt` and the AI job input that holds written answers (`ai_jobs.input` for `SUBMISSION_EVALUATION`). Nothing writes either today.
- **End-to-end test:** the deletion path (delete the user in Clerk → `user.deleted` webhook → `anonymizeIdentity`) has never run. Test it once production has the webhook, before testers arrive ([hosting.md](hosting.md#account-deletion-check-clerk)).

**Android has never been tested; iOS builds are out of scope** (no Apple developer account).

## Status by vision section

### §2 Platform architecture

| Feature | Status | Evidence / notes |
|---|---|---|
| One backend, one API, one database for web and mobile | ✅ | Only `apps/api` imports `@skillprove/database`. Both apps use `packages/api-client`. Health tests ran |
| Web: public landing page | ✅ | `apps/web/src/app/page.tsx`: a landing page with how it works for candidates and companies (restyle step 1, PRs #29 and #30). The company section says what companies can do since Milestones 8 and 12, with no "coming soon" badge (2026-12-22). The footer links to the privacy policy (2026-12-23). `e2e/landing.spec.ts` passed locally on 2026-12-23 |
| Web: candidate registration and sign-in | 🔄 | Clerk pages at `/sign-in`, `/sign-up`. Browser tests for the signed-out and missing-key paths passed in CI #6. Real sign-in confirmed by hand on 2026-11-25; there is no automated test with real Clerk keys |
| Web: company registration | ✅ | Milestone 8: `/company/new` and `POST /companies`, for any user with a verified email. See §3 Companies and [companies.md](companies.md) |
| Web: candidate dashboard | ✅ | Candidate Home (`home-dashboard.tsx`, PR #32): stats, verified skills with medals, takeable assessments. Browser tests ran |
| Web: company dashboard | 🔄 | Company sections for Assessments, Jobs and applicants (M9, M10), Candidates (Discover, Saved, Invitations, M12) and company settings (M8). No overview page with statistics (§5) |
| Web: candidate discovery and search | ✅ | M12 slice 5: filters, ranking by live fit for a chosen job, saved candidates, invite dialog. Browser tests |
| Web: skill assessments | ✅ | Company authoring (`apps/web/src/app/(auth)/(app)/assessments/`, CI #6) and candidates browsing and taking objective assessments (`take/`, M7 slices 17–18). Route, database and browser tests ran |
| Web: assessment results | ✅ | The candidate's result screen with the Skill Passport level per skill (M7 slice 19), and company results for invited candidates (M12 slices 4–5). Browser tests ran |
| Web: Skill Passport | ✅ | `skill-passport/page.tsx`. Browser test "keeps verified, in-assessment and self-reported skills apart" and `skill-passport.db.test.ts` passed in CI #6. Filled by automatic scoring since Milestone 7 |
| Web: profile management | ✅ | `profile/page.tsx`. `candidate-routes.db.test.ts`, `candidate-profile.db.test.ts` and the profile browser tests passed in CI #6. Profile tab confirmed by hand on 2026-11-25 |
| Web: notifications | ✅ | Bell with the unread count and `/notifications` (M10 slice 5). Browser tests; checked by hand on 2026-12-01 |
| Web: account and security settings | 🔄 | `/account` shows email, status and company memberships. Security settings live on Clerk's hosted pages |
| Web: platform administration | ❌ | See §3 administrators |
| Mobile: candidate registration and sign-in | ✅ | Clerk hosted pages through the browser (`components/account-panel.tsx`). Confirmed by hand on an iPhone (iOS, Expo Go) on 2026-11-25. No automated test. **Android:** sign-in cannot complete in Expo Go ([authentication.md](authentication.md#known-limitation-sign-in-on-android-in-expo-go)); a real build (decided 2026-12-22) should fix it but has not been tried |
| Mobile: company account access | 🔄 | Read-only Company tab: company, verification, team, invitations, assessments and jobs (PRs #71 and #72). Authoring stays on the web by design |
| Mobile: candidate profile and profile editing | ✅ | `app/profile/*`. API tests passed in CI #6. Confirmed by hand on an iPhone (iOS, Expo Go) on 2026-11-25: a profile saved on the phone appears on the web. No automated screen tests; Android not verified |
| Mobile: Skill Passport | ✅ | `app/skill-passport.tsx`. API tests passed in CI #6. Confirmed by hand on an iPhone (iOS, Expo Go) on 2026-11-25, including adding a skill from the catalogue (after the dev database was seeded). No automated screen tests; Android not verified |
| Mobile: privacy settings and profile preview | ✅ | `app/profile/privacy.tsx`. API tests passed in CI #6. Toggles and preview confirmed by hand on an iPhone (iOS, Expo Go) on 2026-11-25. No automated screen tests; Android not verified |
| Mobile: assessment invitations | ✅ | M12 slice 6: the list, the accept preview, accept or decline, then the usual take flow; in "what to do next" and notifications. Checked on an iPhone |
| Mobile: assessment completion | ✅ | Skills tab → Take a test (M7 slice 14): confirmation, timer, submit. Checked on an iPhone (iOS, Expo Go); Android not verified |
| Mobile: assessment results | ✅ | Result screen and Skill Passport levels (M7 slice 15). Checked on an iPhone (iOS, Expo Go); Android not verified |
| Mobile: push notifications | 🗄️ | `UserDevice` model. `expo-notifications` is not installed |
| Mobile: account settings | 🔄 | `app/settings.tsx`: language and appearance |
| Mobile: dashboard and activity overview | ✅ | Home tab (`app/(tabs)/index.tsx`): "what to do next" above stats and verified skills (M11a slices 1–2). Checked on an iPhone; Android not verified |
| Web and mobile stay in sync | 🔄 | True by design (one API and database). No cross-platform test |

### §3 User types and permissions

**Candidates**

| Feature | Status | Evidence / notes |
|---|---|---|
| Create an account | ✅ | Clerk plus identity sync (`webhooks/clerk`, `syncFromClerk`, `identity.ts`). `identity-sync.db.test.ts` (13 tests) passed in CI #6 |
| Build a profile: experience, education, certificates, portfolio, languages | ✅ | `/me/profile` and `/me/profile/[section]`. `candidate-profile.db.test.ts`, `candidate-routes.db.test.ts` and the web profile browser tests passed in CI #6. Mobile screens have no automated tests |
| Add skills | ✅ | `/me/skills`, `/skills`. `skills.db.test.ts`, `skill-passport.db.test.ts` and route tests passed in CI #6 |
| Receive assessment invitations | ✅ | M12 slices 3 and 6. Answered in the mobile app; the web lists them without a link |
| Complete assessments | ✅ | Fully objective assessments, on mobile and the web (Milestone 7). Written questions wait for Milestone 13 |
| Assessment history | 🔄 | Each result is shown after the attempt and kept as verified scores in the Skill Passport; the takeable list shows the attempts used. No list of past attempts |
| See verified skill scores | ✅ | `/me/skill-passport` and both screens, now filled by automatic scoring (Milestone 7). Levels and medals shown from confidence 50 |
| Profile visibility and privacy settings | ✅ | `/me/profile/privacy`, `getCandidateView`. Visibility tests in `skill-passport.db.test.ts`, the privacy route test and the privacy browser test passed in CI #6 |
| Share the Skill Passport | ✅ | Share links (M11a): up to 5 labelled links, hash-only tokens, expiry, revoke, view counts; the public page `/passport#token` shows verified skills with levels and medals only. Route, database and browser tests; checked on an iPhone and the web on 2026-12-01 |
| Apply to jobs and follow applications | ✅ | Mobile (M10 slice 6): preview of exactly what the company sees, confirm, the Applied view, withdraw. API route tests; checked by hand on an iPhone (iOS, Expo Go) on 2026-12-01 |
| Notifications | ✅ in-app | Web and mobile (M10 slice 5). Push is Milestone 11 |

**Companies**

| Feature | Status | Evidence / notes |
|---|---|---|
| Register a company account | ✅ | `POST /companies` and `/company/new` on the web (M8). Needs a verified email; 3 per user per 24 hours. Repository, route and browser tests ran (CI) |
| Company profile and information | ✅ | Company settings → Profile (owners and admins edit, others read), `PUT /companies/:id` with `expectedUpdatedAt`. Initials instead of a logo (no files until M14). See [companies.md](companies.md) |
| Invite team members | ✅ | Invite links copied by the inviter (no email sent yet), 7-day expiry, accept by link or under "Invitations for you" (web and mobile). Roles, a last-owner rule (API and database trigger) and Leave company. Tested in CI and on an iPhone (2026-11-29) |
| Search and filter candidates | ✅ | M12 slice 2: only discoverable candidates visible to verified companies, never the company's own members; filters and fit read only what the candidate shows |
| View a candidate's passport within their privacy settings | ✅ | Through `getCandidateView` on the web: applicant detail (M10) and Discover with the candidate page (M12) |
| Create assessments, generate with AI, set difficulty and duration | 🔄 | See §6 |
| Send assessment invitations | ✅ | M12 slices 3 and 5: owners, admins and recruiters of a verified company, from Discover or the saved list, at most 30 per 24 hours |
| Track progress, review completed assessments, AI evaluation reports | 🔄 | Invitations per assessment with their status, and the consented result once completed (M12). No AI evaluation reports (Milestone 13) |
| Compare candidates | ❌ | |
| Review applicants | ✅ | Web (M10 slice 7): applicants per job, what each shared, the dated fit, shortlist and decline. Browser tests (API mocked); checked by hand on 2026-12-01 |
| Assessment history | ✅ | Version history and restore (`/assessments/[id]/versions`), tested in `assessment-generation.db.test.ts` and route tests (CI #6) |
| Save candidates | ✅ | M12 slices 2 and 5: private to the company; the candidate is never told |
| Notifications | ✅ in-app | New applications (owners, admins, recruiters), invitations, verification decisions |

**Platform administrators**

| Feature | Status | Evidence / notes |
|---|---|---|
| Admin role and backend check | 🔄 | `PlatformAdmin` model, `requirePlatformAdmin`. Revoked roles are ignored (`identity-sync.db.test.ts`, CI #6). Used by the company verification routes (M8); no admin screen |
| Assessment management | 🔄 | Admins can **read** any company's assessments, never edit (route test "lets a platform administrator read but not edit", CI #6). No screen |
| User, company and candidate management | ❌ | |
| Reports, analytics, platform statistics | ❌ | |
| Verification and moderation, reports and complaints | 🔄 | Company verification (M8): owners request it, the team checks by hand ([checklist](companies.md#checklist-for-the-team)) and decides through the admin API or the `db:verify-company` dev script, audited, owners notified in-app. No admin screen (M15); no moderation or complaints |
| Platform configuration | ❌ | |
| AI usage monitoring | 🗄️ | Token counts and estimated cost stored per AI job. No admin view |
| System activity logs | 🗄️ | `AuditLog` is written for publishes, profile changes and identity events. No viewer |
| Permissions enforced on the backend | ✅ | Every existing route uses `withAuth` and company role guards. Route role tests and database guard tests passed in CI #6 |

### §4 Candidate profiles

| Feature | Status | Evidence / notes |
|---|---|---|
| Name, headline, biography, location, contact with privacy controls | ✅ | `candidate-profile.db.test.ts`, `candidate-routes.db.test.ts` and the profile browser tests passed in CI #6 |
| Profile photo | ❌ | Shows "photo unavailable". `FileAsset` exists, but no storage (R2) is connected |
| Employment status | 🔄 | Availability (`/me/profile/availability`). Stored and read in database tests (CI #6); the update endpoint has no dedicated test |
| Experience, education, certifications, portfolio, languages | ✅ | "manages education, certificates, portfolio and languages", experience date tests and section route tests passed in CI #6 |
| Technical and soft skills | 🔄 | One skill list grouped by category (for example `communication`). There is no technical/soft split |
| Skill Passport: verified, being assessed and self-reported kept separate | ✅ | `skill-passport.ts`; `skill-passport.db.test.ts` and the passport browser test passed in CI #6 |
| Verified skill details (score, date, difficulty, status, verification) | 🔄 | Real scores since Milestone 7: score, level, medal and confidence on the Skill Passport. "How this score was produced" is shown only on company invitation results (M12) |
| Verified scores are immutable | ✅ | Database triggers plus a single write path (`recordVerifiedSkillScore`). "discards direct edits to a verified score", "refuses a calculation without evidence", "never overwrites a completed evaluation" and related tests passed in CI #6 |
| Private by default | ✅ | "creates a profile with the most private defaults" and "hides a private profile from every company" passed in CI #6 |
| Profile preview ("what companies see") | ✅ | `GET /me/profile/preview`, on the privacy screen on web and mobile. "previews the filtered view for the candidate" and the privacy browser test passed in CI #6. Mobile screen confirmed by hand on an iPhone (iOS, Expo Go) (2026-11-25); Android not verified |

### §5 Company platform

| Feature | Status | Evidence / notes |
|---|---|---|
| Company dashboard with statistics | ❌ | |
| Job posts (draft, publish, close; verified companies only) | ✅ | Milestone 9, web. See [jobs.md](jobs.md) |
| Candidate discovery with filters | ✅ | M12 slices 2 and 5 |
| Candidate comparison | ❌ | |

### §6 AI-powered assessment system

| Feature | Status | Evidence / notes |
|---|---|---|
| Creation: title, description, skills, difficulty, question count, duration, type | ✅ | Web wizard and editor, API under `/companies/[id]/assessments` and `/assessments/[id]`. Route, database and browser tests (wizard, manual draft, editor) passed in CI #6 |
| Evaluation criteria | ✅ | Rubric editor; "refuses to publish a rubric whose weights do not total 100" passed in CI #6 |
| Passing score | ✅ | Optional, per invitation, for the company only, and shown to the candidate before accepting (M12). Public assessments have none |
| Difficulty levels Beginner, Intermediate, Advanced | ✅ | `ASSESSMENT_DIFFICULTIES` in `packages/shared`, validation tests ran |
| Question types: multiple choice, true/false, short answer, scenario, practical | ✅ | Authoring only. Codec round-trip tests ran (`assessment-engine/src/engine.test.ts`). Multiple select is also supported |
| AI generation | ✅ | `packages/ai`, tests ran against a mock provider. Works for real on the website (2026-11-26) after three fixes: CORS allows `Idempotency-Key` (`4ec4444`), 90 s timeout with low thinking (`599f337`), and fallback models when one is busy (`3807875`). Default model `gemini-3.8-flash`; `gemini-2.5-flash` is closed to new API keys. Free-tier Flash models are often busy (503) |
| Structured, validated AI output | ✅ | Zod schema plus request checks plus repair prompt, `packages/ai/src/ai.test.ts` ran |
| Company reviews AI output before use | 🔄 | AI output is always a draft; a person must publish before anyone can be invited to it |
| Candidates open, read, start, answer, submit, see status and results (web and mobile) | ✅ | Milestone 7, for fully objective assessments. Written questions are behind `WRITTEN_ANSWERS_TAKEABLE` (M13 slice 3), which stays off |
| Automatic scoring of objective questions | ✅ | `scoreObjectiveAttempt` and `calculateVerifiedSkillScore` (`assessment-engine`), run by `scoreAttempt` after every submit (M7 slices 9–10). Unit, route and database tests ran |
| AI evaluation against rubrics, with question scores, strengths, weaknesses, feedback, summary | 🔄 | Milestone 13 in progress: engine and data (slice 1), the evaluator in `packages/ai` (slice 2), taking written questions behind a switch (slice 3). The pipeline and human review (slices 4–5) are not built, so nothing is evaluated yet |
| Provider-independent abstraction, Gemini first | ✅ | `AiProvider`, `GeminiProvider`, tests ran (adapter against a fake `fetch`) |
| JSON responses, schema validation, retries, timeouts, error handling | ✅ | `packages/ai`, tests ran |
| Usage tracking and cost controls | ✅ | Per-user, per-company and concurrency limits; usage and cost recorded. `assessment-generation.db.test.ts` passed in CI #6 |
| Evaluation versioning | 🗄️ | `promptVersion` on evaluations, `formulaVersion` on score calculations |
| Auditability | ✅ | Publishing writes an audit record in the same transaction. `audit.db.test.ts` and the publish test passed in CI #6 |

### §7 Invitations and notifications

| Feature | Status | Evidence / notes |
|---|---|---|
| Assessment invitations | ✅ | `AssessmentInvitation` and `SavedCandidate` (M12 slice 1), with database rules in `20261205100000_assessment_invitations`, `20261206100000_invitation_cancel_visibility` and `20261207100000_invitation_not_own_members` |
| Candidate and company notification events | ✅ | Invitations, verification decisions, new applications, shortlisted and declined; IDs only in payloads |
| In-app notifications | ✅ | Web and mobile, with the unread count (M10 slice 5) |
| Mobile push (Expo) | 🗄️ | `UserDevice` model only |
| Email notifications | ❌ | No email provider |

### §8 Business model

| Feature | Status | Evidence / notes |
|---|---|---|
| Free for companies, no payment barriers | ✅ | There is no payment or limit-by-plan code. The only limits are AI cost limits |
| Extensible subscriptions and entitlements | ❌ | Nothing yet |

### §9 Technology stack

| Feature | Status | Evidence / notes |
|---|---|---|
| Web: Next.js, React, TypeScript, Tailwind, shared design system, responsive | ✅ | `apps/web`. Builds in CI |
| Mobile: React Native, Expo, TypeScript, Expo Router, shared tokens and API contracts | ✅ | `apps/mobile` (Expo SDK 58). Checked by hand on an iPhone (iOS, Expo Go); Android not verified |
| Backend: Next.js REST API, shared logic, Zod, server-side authorization | ✅ | `apps/api`, `packages/validation`, `packages/permissions` |
| Database: PostgreSQL on Neon with Prisma | ✅ | `packages/database` |
| Clerk authentication, sessions, webhook sync, roles | ✅ | Identity sync and role tests passed in CI #6; sign-in used by hand on the web and on an iPhone (iOS, Expo Go); Android not verified |
| Social sign-in | ❓ | No code involved: Clerk's hosted pages show whichever providers are enabled in the Clerk dashboard. Check Clerk Dashboard > User & Authentication > Social connections |
| Cloudflare R2 storage | ❌ | `FileAsset` model only |
| Expo push, email | ❌ | |
| Gemini first, OpenAI later | 🔄 | Gemini adapter used for real since 2026-11-26, with fallback models on 503. No OpenAI adapter; the abstraction allows one |

### §10 Design system and user experience

| Feature | Status | Evidence / notes |
|---|---|---|
| Brand colours #222c6e and #2f5be0 | ✅ | `packages/shared/src/design/tokens.ts` (`primary`, and `accent`/`ring`). Contrast tests ran |
| Consistent spacing, typography, accessible contrast | ✅ | Design tokens, `tokens.test.ts` ran |
| Responsive layouts | ✅ | Browser tests "has no horizontal overflow" at several widths, "uses a drawer below the lg breakpoint" and "candidate screens fit a phone" passed in CI #6 |
| Subtle animations | 🔄 | Few; reduced-motion support on mobile (`use-reduced-motion.ts`) |
| Loading, skeleton, empty and error states, confirmation dialogs | ✅ | `components/ui` on both platforms. Web browser tests (loading and disabled states, dialogs, alert dialog, empty and error states on the assessment list) passed in CI #6 |
| Toast notifications | ❌ | No toast component on either platform |
| Light, dark and system appearance | ✅ | Web: browser tests "defaults to Albanian and the system theme", "system follows the device setting" and "switching theme … survives a reload" passed in CI #6. Mobile: `preferences-provider.tsx`, style unit tests ran |
| Central translations, Albanian default, English | ✅ | `packages/shared/src/i18n`, `DEFAULT_LOCALE = "sq"`. Key-parity test ran |
| Kosovo formatting: sq, Europe/Belgrade, EUR, +383 | ✅ | `REGION` in `packages/shared/src/i18n/index.ts`: `formatDate` uses the time zone, `formatCurrency` uses EUR, `formatPhone` formats +383. `i18n.test.ts` ran |
| Ready for more countries and languages | 🔄 | Region settings live in one place, but there is only one region |

### §11 Security and data protection

| Feature | Status | Evidence / notes |
|---|---|---|
| Role-based permissions, ownership checks | ✅ | Route role tests and "never lets one candidate change another's records" passed in CI #6 |
| Company data isolation | ✅ | `companyScope`, composite keys. `isolation.db.test.ts` passed in CI #6 |
| Candidate privacy | ✅ | `getCandidateView`. Visibility tests and "enforces candidate privacy for other signed-in users" passed in CI #6 |
| Server-side validation | ✅ | Every route parses input with `packages/validation`. Validation tests ran |
| Secure authentication | 🔄 | Clerk token verification, `auth.test.ts` ran with mocks. Real sign-in checked by hand on the web and an iPhone (iOS, Expo Go); not on Android |
| Rate limiting | 🔄 | AI generation, company creation (3 a day), discovery (60 reads a minute), invitations (30 a day) and the public passport route. No general limit per client address (Milestone 16) |
| Input sanitization | 🔄 | Zod on input, React escapes output, pattern-based content screen for assessments. No HTML is stored |
| Audit logs | ✅ | Written for key actions, append-only. `audit.db.test.ts` passed in CI #6 |
| Secure file access | ❌ | No file storage yet |
| No unauthorized access to assessments | ✅ | Same 403 for missing, foreign and deleted; candidates never receive answer keys. Route tests passed in CI #6 |
| Submission integrity | ✅ | Immutable-submission triggers (`assessments.db.test.ts`, CI #6) and the submit endpoint with a server-side deadline and grace period (M7 slice 8, CI #13) |
| No unauthorized score changes | ✅ | Triggers plus a single write path. Score tests in `skills.db.test.ts` passed in CI #6 |

### §12 Principles and §13 development instructions

These are rules, not features. Current gap against them: principle 5 (human review of AI evaluation is Milestone 13 slice 5, not built). §13 is followed through `AGENTS.md` and `CLAUDE.md`.

## Web vs mobile

| Feature | Web | Mobile |
|---|---|---|
| Sign in / sign up (Clerk) | ✅ hosted pages | ✅ hosted pages in the browser |
| Language switch, light/dark/system | ✅ | ✅ |
| Profile: view and edit every section | ✅ | ✅ |
| Availability | ✅ | ✅ |
| Self-reported skills | ✅ | ✅ |
| Skill Passport | ✅ | ✅ |
| Privacy settings and profile preview | ✅ | ✅ |
| Account page | ✅ email, status, memberships | Settings only (language, appearance) |
| Company: create a company, profile, members, invitations, verification | ✅ | ❌ by design (web only) |
| Company: name, your role, verification status, Leave company | ✅ | ✅ Company tab (with the verification note and follower count) |
| Company: team and pending invitations (invitations for owners and admins) | ✅ manage | ✅ read-only, Company tab |
| Invitations for you (accept without the link) | ✅ | ✅ Company tab and Settings |
| Company: list and read assessments | ✅ | ✅ read-only, Company tab → Assessments |
| Company: create, edit, AI-generate, publish assessments | ✅ | ❌ by design (web only) |
| Company: write, publish and close job posts | ✅ | ❌ by design (web only) |
| Company: applicants, shortlist and decline | ✅ | ❌ by design (web only) |
| Company: discover, save and invite candidates; invitation results | ✅ | ❌ by design (web only) |
| Apply, Applied view, withdraw | ❌ by design (mobile first) | ✅ Jobs tab |
| Company: list and read job posts | ✅ | ✅ read-only, Company tab → Jobs |
| Jobs feed ranked by fit, job detail, save, follow | ❌ (mobile first) | ✅ Jobs tab |
| Take assessments, see results | ✅ `/take` | ✅ Skills tab → Take a test |
| Home: "what to do next" | ✅ (above today's Home) | ✅ (above today's Home) |
| Tabs Home, Jobs, Skills, Profile (+ Company) | — | ✅ |
| Share links (create, list, revoke, QR) | ❌ by design (mobile only); the public page is on the web | ✅ Profile → Share |
| Company overview with statistics | ❌ | ❌ by design (web only) |
| Notifications | ✅ | ✅ |

✅ in this table means the screen exists. It does not mean it has been verified (see the status tables).

## Where the current plan disagrees with the vision

**Decided 2026-11-25: all ten recommendations accepted as written.** The roadmap below reflects them.

| # | Vision says | Code / plan does | Recommendation |
|---|---|---|---|
| 1 | Candidates get assessments through **company invitations** (§3, §6, §7) | Milestone 7 decision 12: candidates pick from a **public catalogue** of `PUBLIC` assessments | Keep the public catalogue for Milestone 7 (no invitation model needed yet, so the loop can be tested end to end sooner). Add invitations right after as the main way in, with public assessments as a secondary path. The `Assessment.visibility` enum (`PUBLIC`, `INVITE_ONLY`) already supports both |
| 2 | Companies set a **passing score** (§6) | Milestone 7 decision 8: **no threshold**; store 0–100 only | Keep scores as 0–100. Add an optional, company-only passing score with the invitations milestone. Never show pass/fail to the candidate as a verified result, and never act on it automatically (principle 5) |
| 3 | **Three** difficulty levels (§6) | Authoring uses three (`ASSESSMENT_DIFFICULTIES`). The database enum, the `auto-v1` weights and the level labels also have **Expert** | Keep three levels for assessments, as now. Keep Expert only as a score label (80+), since that describes a result, not an assessment. Remove the unused Expert weight in a later formula version, or leave it, since no assessment can have it |
| 4 | Companies **review and compare** results (§5, §6) | Milestone 7 decision 12: companies see **no results** yet | Agree for Milestone 7. Make "company sees results, filtered by candidate privacy" the next milestone after invitations, because it completes the core loop |
| 5 | Full platform (§2–§11) | `HARTA.md` describes a narrow 4-screen course scope | Keep `HARTA.md` as the course MVP and point it to the vision (done in this change). Treat `VISION.md` as the long-term target |
| 6 | Companies **register** themselves (§3) | No way to create a company exists. Planned nowhere before the old "M9" | Add company onboarding (create company, owner membership, invite team) as the first milestone after M7. Without it, steps 1 and 2 of the loop can't happen outside the database |
| 7 | **AI** evaluates answers (§1, §6) | Milestone 7 scores objective questions automatically; AI evaluation comes later | Agree: matches principle 5. Record it in the roadmap (below) |
| 8 | Mobile is a full app for both candidates and companies (§2) | Company features on mobile are read-only; authoring is web only | Keep authoring on the web. Add company read views (results, invitations) to mobile when those features exist |
| 9 | Landing page and dashboards (§2, §5) | Both apps open on an API connection-check screen | Replace with a real landing page and candidate home once the loop works; low priority until then |
| 10 | Old `PROGRES.md` milestones 8–12 (per-company sharing, then company side, then hiring tools) | Order doesn't follow the vision's core loop | Use the roadmap below |

## Roadmap

M1–M7 stay as they are. Order from 2026-12-01: 11a, then 12, then 11b once a development build is decided (Expo Go has no remote push). M8 onward was reordered on 2026-11-28 for job posts with a fit score and a mobile-first app (see [the plan](#plan-jobs-fit-score-and-a-mobile-first-app-decided-2026-11-28)): jobs and applications come before assessment invitations, and push notifications move earlier. Old numbers: invitations were M9, company results M10, discovery M11, AI evaluation M12, notifications M13.

| # | Milestone | Unblocks | Status |
|---|---|---|---|
| 1–6 | Foundations, database, auth, profiles and Skill Passport, design system and i18n, assessment creation | | Built. Database, route and browser tests passed in CI #6 |
| 7 | Candidates take assessments; **automatic** scoring of objective questions; verified scores | Loop steps 3–5 | ✅ Done (slices 1–21). Open-ended questions wait for Milestone 13 (AI evaluation) |
| — | **Before M9:** expand the skill catalogue (35 skills: more technology, design, marketing, languages and soft skills in `skill-taxonomy-data.ts`), so jobs can state their requirements | Jobs and fit | ✅ 119 skills in 16 categories (2026-11-29); search ignores Albanian marks |
| 8 | Company onboarding: create a company, profile, owner membership, team invitations. Unverified companies can draft jobs; publishing needs verification | Loop step 1 for real companies; jobs | ✅ Done (PRs #49–#58): companies, team roles with a last-owner rule, invite links, Leave company, verification requests with a manual checklist, web screens, mobile read view. See [companies.md](companies.md) |
| 9 | **Jobs and fit:** job posts (web editor), the candidate jobs feed and job detail (mobile first), fit `fit-v1` shown to the candidate (live), **company follow** (candidates follow companies; the feed shows their new jobs and assessments; companies see a follower count only) | Mobile-first jobs | ✅ Done (PRs #60–#67): job posts with publish and close, `fit-v1`, the candidate feed and job detail on mobile, save, follow, demo jobs. Following does not change the feed yet. See [jobs.md](jobs.md) and the [summary](#milestone-9-summary) |
| 10 | **Applications:** one-tap apply with a dated fit snapshot, the candidate's applications, the company applicants table through `getCandidateView`, status changes, in-app notifications | Loop step 6 for applicants | ✅ Done (PRs #74–#80 and slice 8): apply with explicit consent on mobile, applicants on the web, in-app notifications, demo applications. See [jobs.md](jobs.md) and the [summary](#milestone-10-summary) |
| 11a | **Mobile-first, part 1 (Expo Go):** the "what to do next" Home, the new tabs (Home, Jobs, Skills, Profile, Company for members), a shareable Skill Passport link and QR (verified skills only, revocable) | Candidate engagement; sharing verified skills | ✅ Done (PRs #83–#89 and slice 7). See the [summary](#milestone-11a-summary) |
| 11b | **Mobile-first, part 2 (development build):** Expo push (opt-in, at most one a day, new jobs only at fit ≥ 70), device registration, a sending job (the queue part of M16 moves here); with the other development-build items (Android sign-in in Expo Go, native Google sign-in, the shrinking tab bar) | Vision §7 push | Development builds decided 2026-12-22 (EAS, see [beta readiness](#beta-readiness-decisions-2026-12-22)); push not started |
| 12 | **Discovery and invitations:** discoverable candidates ranked by fit per job, **saved candidates** (private to the company; the candidate is not notified), assessment invitations (accept/decline, deadlines, optional passing score), company results for invited candidates | Loop step 2; Vision §5 | ✅ Done 2026-12-16: [summary](#milestone-12-summary) |
| 13 | AI-assisted evaluation with human review, for short-answer and scenario questions (makes them takeable) | Vision §6 AI evaluation | In progress: [plan](#milestone-13-plan-decided-2026-12-16) |
| 14 | Files and media (Cloudflare R2): profile photos, file submissions | Vision §4 photo, §11 file access | Not started |
| 15 | Platform administration: users, companies (including verification for publishing jobs), moderation, AI usage, audit log viewer | Vision §3 administrators | Not started |
| 16 | Production readiness: monitoring, general rate limiting, production database, toasts, email notifications, a **delete-account endpoint and data export** (GDPR: today a candidate can delete only their profile, and Account and settings points there), a **privacy impact note** for job matching and fit (required before launch), and a **privacy policy and terms of use** (required before real users; the landing page footer links to them once they exist), a **stable public web address** for Skill Passport share links, set as `EXPO_PUBLIC_WEB_URL` in app builds (links point at `<address>/passport#token`; quick tunnels change address on every restart, so links made with one stop working), and **`RATE_LIMIT_HASH_KEY`** set to a long random secret in the production API (the public passport route refuses with 503 without it; development uses a fixed key) | Launch | Hosting for the closed test decided 2026-12-22 ([hosting.md](hosting.md)), not set up; the rest not started |
| 17 | Per-company Skill Passport sharing (the public link moved to M11) | Vision §3 sharing | Postponed |
| 18 | Entitlements, pricing, more countries | Vision §8, §10 | Out of scope for now |

**Not planned:** candidate-to-candidate friends or follow. Maybe later; it needs a design for blocking, reporting and moderation first.

## Plan: jobs, fit score and a mobile-first app (decided 2026-11-28)

A new direction, not in VISION.md: companies post jobs, and candidates see how well they fit, with an explanation. The app becomes mobile first for candidates; companies work mainly on the web. Nothing here is built yet.

### Decisions

| Question | Decision |
|---|---|
| Who can publish jobs | Unverified companies can draft; publishing needs `verificationStatus` VERIFIED |
| Who can see jobs | Signed-in users only |
| Fit for companies and candidates | The company sees the **snapshot taken when the candidate applied, with its date**; the candidate sees a **live** fit |
| Formula weights | `fit-v1` as below, documented as "to be tuned" |
| Salary | Shown on the job as information only; never part of fit |
| Company authoring on mobile | Read-only; authoring is on the web |
| Push notifications | Opt-in only, at most one a day, new jobs only when fit ≥ 70 |
| Shareable Skill Passport link | Verified skills and medals only; never self-reported skills or contact details; revocable |
| Order | Apply (M10) comes before assessment invitations (M12) |
| Candidate-to-candidate follow | Not planned (see the roadmap note) |

### Fit formula `fit-v1` (to be tuned)

A pure, tested function in `packages/shared`, versioned like `auto-v1`; every stored fit carries its version.

Credit per skill (0 to 1), comparing the candidate's level with the job's minimum (Beginner 1 … Expert 4):

| Evidence | At or above the minimum | 1 below | 2 below | Lower or none |
|---|---|---|---|---|
| Verified, confidence ≥ 50 (the level the medal shows) | 1.0 | 0.6 | 0.3 | 0 |
| Verified, confidence < 50 (level from the score) | 0.7 | 0.4 | 0.2 | 0 |
| Self-reported only | 0.5 | 0.3 | 0.1 | 0 |

- Medals are not a separate input: a medal is the verified level, so counting it again would double-count.
- **fit = round(70·R + 15·O + 15·G)**: R is the average credit over required skills, O over optional skills (if a job has none, their 15 points go to R), G the average of work mode, employment type and location (remote job 1; onsite or hybrid: same city 1, same country 0.5, else 0; a preference the candidate left empty counts 0.5).
- Never an input: name, photo, age, gender, nationality, languages, education.
- **Details settled when it was built** (M9 slice 2, `calculateFit` in `packages/shared/src/fit.ts`):
  - A verified score always takes precedence over a self-reported level, even when the claim would earn more credit (decided 2026-11-29). **Why:** a verified score is what an assessment actually showed, and a claim cannot outweigh evidence. If it could, claiming a higher level would raise a candidate's fit above what they proved, which rewards inflated claims and makes verifying a skill look like a risk. Confidence below 50 uses the level the score falls in.
  - Location for onsite and hybrid jobs: the same city (ignoring case and Albanian marks) in the same country is 1, the same country 0.5, another country 0. A candidate without a city gets at most 0.5; one without a country counts 0.5.
  - If a job has no required skills (drafts only, since publishing needs one), the 70 points move to optional skills, mirroring the rule for no optional skills.
  - The arithmetic is exact (whole tenths, integer fractions), and halves round up: 74.5 is 75.
  - "What would raise it" lists only skills below full credit with a gain of at least 1 point, largest first; the API links each to a takeable assessment when one exists.
- "What would raise it": for each skill below full credit, the gain if it were verified at the minimum level, ranked, linked to a takeable assessment when one exists.

Example, "Backend developer" (required SQL Intermediate, JavaScript Advanced, TypeScript Intermediate; optional React Beginner; hybrid, full-time, Prishtinë). A candidate with SQL verified Advanced (1.0), JavaScript verified Intermediate (0.6), TypeScript self-reported Advanced (0.5), no React, and matching logistics: R = 0.70, O = 0, G = 1, so fit = 49 + 0 + 15 = **64%**. Verifying TypeScript at Intermediate would add about 12; React at Beginner about 15.

### Data model (all new tables)

- `JobPost`: company, title, description, city, country, work mode, employment type, language, optional salary (information only), status (draft, open, closed), publish and close dates.
- `JobPostSkill`: skill, required or optional, minimum level.
- `JobApplication`: job, candidate, status (submitted, viewed, shortlisted, declined, withdrawn), fit snapshot with version, breakdown and date. One per job and candidate.
- `SavedJob`; `CompanyFollow` (candidate, company; companies see a count only); `SavedCandidate` (M12, private to the company); `PassportShareLink` (token hash, expiry, revoked).
- `NotificationType` gains `JOB_MATCH` and `APPLICATION_UPDATE`; payloads stay IDs only.

### Endpoints (summary)

Company: jobs CRUD with publish and close, applicants with their fit snapshot (through `getCandidateView`), application status. Candidate: jobs feed ranked by fit, job detail, live fit, apply and withdraw, applications, saved jobs, follow and unfollow. Mobile platform: device registration, notifications, share-link create and revoke, and a public `GET /passport/:token` added to `public-routes.ts` on purpose.

### Mobile first

Tabs Home, Jobs, Skills (Passport and Take together), Profile. Home is a "what to do next" list (finish your profile, jobs that fit, the assessment that would raise your fit most, application updates). One-tap apply shows what the company will see under the candidate's privacy settings. Push permission is asked after the first application, not at launch.

### Fairness and privacy

- Fit is **advisory**: no automatic rejection, no hiding below a cutoff; the company screen says so.
- Self-reported skills are capped at half credit and labelled in every breakdown.
- **The company-side fit uses only what `getCandidateView` shows**, so a fit can never reveal skills or a location the candidate hid. The candidate is told which fit the company sees.
- A company sees fit only for applicants, and later (M12) for discoverable candidates whose visibility allows it.
- GDPR Article 22 (profiling): fit stays advisory and explainable; a **privacy impact note** is required before launch (M16).

## Milestone 9 plan (decided 2026-11-29)

Jobs and fit, following [the 2026-11-28 plan](#plan-jobs-fit-score-and-a-mobile-first-app-decided-2026-11-28). Done; see the [summary](#milestone-9-summary).

### Decisions

| Question | Decision |
|---|---|
| Who publishes jobs | Owners and admins publish and close. Recruiters draft and edit |
| Location | Every job states **remote** or a **city**; there is no default |
| Verification revoked later | Open jobs are **paused**: hidden from the feed, data kept. They resume when the company is verified again |

### Slices

0. **Before M9: skill catalogue.** About 120 skills in `skill-taxonomy-data.ts` (Albanian and English names, aliases), soft skills as their own category; existing slugs never change, since verified scores point at them. Skill search ignores Albanian marks ("e"/"ë", "c"/"ç"). Tests: unique slugs and aliases, every category exists, the seed runs twice cleanly, accent-insensitive search.
1. **Schema and repository:** `JobPost`, `JobPostSkill` (required or optional, minimum level), `CompanyFollow`, `SavedJob`. Hand-written rules: publishing needs a VERIFIED company, an open job has at least one required skill and remote or a city, a closed job stays closed, and paused jobs are excluded from the feed.
2. **`fit-v1`:** a pure, versioned function in `packages/shared` (credit table, 70/15/15) with "what would raise it", tested against the worked example above (64%), no optional skills and empty preferences.
3. **Company jobs API:** create and edit (owners, admins, recruiters), publish and close (owners and admins), audited; a clear error when the company is not verified; pausing and resuming when verification changes.
4. **Candidate API:** jobs feed ranked by live fit (signed in only), job detail with the breakdown, save, follow and unfollow (companies see a count only).
5. **Web job editor:** list, draft, publish and close, with a notice while the company is not verified; the skill picker uses the new catalogue.
6. **Mobile first:** jobs feed and job detail with the fit, why, and what would raise it (linked to a takeable assessment when one exists); save and follow.
7. **Docs and demo:** docs, demo seed jobs and an M9 summary.

### Milestone 9 summary

Done on 2026-11-30, in PRs #60 (skill catalogue) to #67, plus this slice. Details in [jobs.md](jobs.md).

| Slice | What | Evidence |
|---|---|---|
| 0 | Skill catalogue: 119 skills in 16 categories, search ignores Albanian marks | PR #60. Unit and database tests |
| 1 | `JobPost`, `JobPostSkill`, `SavedJob`, `CompanyFollow`, with publishing, location, closed-is-final and pause-on-unverify rules in the database | PR #61. Database tests in CI |
| 2 | `fit-v1` in `packages/shared`: skills and logistics only, exact arithmetic, "what would raise it" | PR #62. Unit tests, including the worked example (64) |
| 3 | Company jobs API: create, edit with `expectedUpdatedAt`, publish and close by role, audited | PR #63. Route and database tests in CI |
| 4 | Candidate jobs API: feed ranked by live fit, detail with the breakdown, save, follow; members see a follower count only | PR #66. Route and database tests in CI |
| 5 | Web job editor: list, draft, publish, close, verification notice, catalogue skill picker | PR #64. Browser tests (API mocked); checked by hand in a browser on 2026-11-29 |
| 6 | Mobile Jobs tab (For you, Saved) and job detail with fit, why and raise | PR #67. Unit tests for the helpers; checked by hand on an iPhone (Expo Go) on 2026-11-30. No automated screen tests; Android not verified |
| 7 | Docs, four demo jobs (the seed verifies the demo company only, audited) | This slice. Unit and database tests |

Also in M9: Albanian dates no longer depend on the browser's or phone's locale data (PR #65; Chrome printed "M11").

**Not done in M9:** following does not change the feed (not scheduled yet; it would fit the Milestone 11 Home); applying is Milestone 10; feed search and filters are Milestone 12. A **privacy impact note** for fit is still required before launch (Milestone 16).

### After Milestone 9 (2026-11-30)

Mobile work between M9 and M10, each checked by hand on an iPhone (iOS 27, Expo Go); Android not verified.

| PR | What |
|---|---|
| #69 | **Liquid Glass tab bar** on iOS 26 and later (iOS's own tab bar, SF Symbols, system font; Android and older iOS keep the app's tab bar), at most **five tabs** (Home, Jobs, Tests, Passport, Company for members) decided once from `/me`, **Profile** moved to a pushed screen opened from a glass **Profile button** in every tab's header, the `LiquidGlass` wrapper with solid fallbacks for "Reduce Transparency" and "Increase Contrast", and the app theme passed to iOS (`Appearance.setColorScheme`) |
| #70 | **Static tab bar:** shrink on scroll could not be made to work in Expo Go, so the bar stays full size; a known limitation in [design-system.md](design-system.md#known-limitation-the-tab-bar-does-not-shrink-on-scroll) |
| #71 | **Company tab as a read-only hub:** company, role, verification (with the team's note), follower count, Leave company, then Assessments, Team and (owners and admins) pending Invitations as their own screens |
| #72 | **Company tab Jobs:** the company's jobs with a status filter and a read-only job detail |

## Milestone 11a plan (decided 2026-12-01)

The parts of Milestone 11 that work in Expo Go: the "what to do next" Home, the new tabs and a shareable Skill Passport link. Push notifications need a development build (Expo Go has no remote push from SDK 53 on), so they move to Milestone 11b, together with the other development-build items (Android sign-in in Expo Go, native Google sign-in, the shrinking tab bar). Order after this: Milestone 12, then 11b once a development build is decided. All seven slices are built; see the [summary](#milestone-11a-summary).

### Already decided (2026-11-28 and 2026-12-01)

- **Tabs:** Home, Jobs, Skills (the Skill Passport and taking assessments together), Profile, and Company for company members. At most five, as today.
- **Home** is a "what to do next" list: finish your profile, jobs that fit, the assessment that would raise your fit most, application updates.
- **Share link:** a long random token of which only the hash is stored; revocable and optionally expiring; **verified skills and medals only**, with no name or contact details unless decided otherwise; the page is not indexed; the public route is rate-limited and added to `public-routes.ts` on purpose; the token is never logged.

### Decided 2026-12-01

1. **Up to 5 active share links** per candidate, each with a label (such as "Teknika interview") and revoked on its own.
2. **Shown once:** only the token's hash is stored, so a link and its QR code are shown once, when created; afterwards the candidate creates a new one.
3. **Expiry:** 7, 30 or 90 days, or never; **30 days by default**.
4. **Per skill on the page:** level, medal, an outdated marker and the month it was last verified. **No numeric score.**
5. **No identity** on the page: no name, photo, headline or contact details.
6. **Private profiles can share:** creating a link is an explicit act, and it shares verified skills only.
7. **View counts:** the candidate sees how many times each link was opened and when last. No viewer data is kept.
8. **Rate limits in Postgres** (no new service): 30 page loads a minute and 10 failed lookups per 10 minutes, each per hashed client address.
9. **The token travels in the URL fragment**, so it never reaches a server or platform log.
10. **Next steps on the web Home too**; share links are managed on mobile only.
11. **Home layout:** "What to do next" on top, today's Home content below.
12. **Link address:** the web dev server's cloudflared address, as `EXPO_PUBLIC_WEB_URL`. Quick tunnels change address on every restart, so it is read from the running cloudflared when slice 6 needs it (on 2026-12-01 both tunnels were down after a network change).

### Design

**Next steps.** A pure function in `packages/shared` ranks what to do next from the candidate's data; `GET /me/next-steps` returns the top items, each with the IDs its screen needs (never names or scores beyond what the candidate already sees):

| Item | When | Opens |
|---|---|---|
| Continue an assessment | An attempt in progress | The attempt |
| Application update | An unread shortlisted or declined notification | The application |
| Company invitation | A pending invitation to the user's email | Invitations |
| Finish your profile | Profile completeness below 100% (the next missing item first) | That item |
| Jobs that fit | Up to three open jobs with live fit ≥ 70, best first | The job |
| Raise your fit | The takeable assessment with the largest gain across those jobs | The assessment |

**Tabs.** `(tabs)` becomes Home, Jobs, Skills, Profile (+ Company). Skills has two views, like Jobs: **Passport** and **Take a test**. Profile becomes a tab, so the header's Profile button goes; Settings is reached from Profile; the notifications bell stays in the header. Existing deep links (`/take?assessmentId=`, `/skill-passport`, notification targets) keep working.

**Share link.**
- Token: 32 random bytes (base64url, 256 bits). Only its SHA-256 is stored; the token is returned once, when the link is created. At most 5 active links per candidate, each labelled, expiring after 7, 30 (default) or 90 days or never.
- The token travels in the URL **fragment** (`/passport#<token>`), so it never reaches a server or platform access log. The public page reads it in the browser and sends it to the API in a header. Our code never logs the header or the token; a test checks that nothing logged contains it.
- `GET /api/v1/passport` (public, listed in `public-routes.ts` with a comment): verified skills with level, medal, outdated marker and the month last verified, and the link's own dates. No numeric score and no identity. Private profiles can share. Unknown, revoked and expired tokens all get the same 404. Responses carry `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`; the page has a `noindex` meta tag and `Referrer-Policy: no-referrer`.
- Rate limits on the public route, kept in Postgres: 30 page loads a minute and 10 failed lookups per 10 minutes, per hashed client address (no raw address stored).
- Candidates create, list and revoke links (`/me/passport/links`), on mobile only; each shows its view count and last view, with no viewer data. Creating and revoking are audited with IDs only. Links are deleted with the account.

### Slices

1. **Next steps:** the ranking function with unit tests, `GET /me/next-steps`, the api-client method, route tests.
2. **Home, mobile and web:** "What to do next" at the top of Home, today's content below; each item opens its screen; an empty state for a new candidate. iPhone check and browser tests.
3. **Tabs:** Home, Jobs, Skills, Profile (+ Company); the Skills screen with Passport and Take a test; Profile as a tab with Settings inside; deep links kept; `tabs.ts` tests. iPhone check, including Liquid Glass.
4. **Share links, data and API:** `PassportShareLink` (user, token hash, label, expiry, revoked, created, view count and last view) with database rules (hash unique, at most 5 active per user), the Postgres rate-limit table, the candidate endpoints, the public endpoint with uniform 404s and noindex headers, audit, deletion policy in `database.md`. Database and route tests, including "the token is never logged".
5. **Public page (web):** `/passport#token`, public in the web proxy too: verified skills with levels and medals, what "verified" means, an expired-or-revoked state; noindex and no-referrer. Browser tests and screenshots (light, dark, 360 px).
6. **Mobile sharing:** in Profile, create a link (label, expiry), shown once with a QR code, the share sheet and copy; the list of links with revoke. iPhone check.
7. **Docs and an M11a summary:** what is public and why, `authentication.md` (the public route), `candidate-profiles.md`.

### Milestone 11a summary

Done on 2026-12-01, in PRs #83 to #89, plus this slice.

| Slice | What | Evidence |
|---|---|---|
| 1 | `nextSteps` in `packages/shared` and `GET /me/next-steps`: an attempt in progress, application updates, invitations, the next profile item, jobs with fit ≥ 70, the best "raise your fit" assessment | PR #83. Unit tests for the ranking; route tests on a local database |
| 2 | "What to do next" above today's Home on mobile and the web, a welcome for new candidates, an empty state | PR #84. Browser tests; checked on an iPhone and the web |
| — | The header notifications bell at full size (it was squashed to a dot) | PR #85. Measured in the browser |
| 3 | Tabs Home, Jobs, Skills (Passport and Take a test), Profile, Company for members; old `/take` and `/skill-passport` links redirect | PR #86. `tabs.ts` unit tests; checked on an iPhone, including Liquid Glass |
| 4 | Share links, data and API: hash-only tokens, up to 5 active, expiry, revoke, view counts, the public `GET /passport` with uniform 404s, noindex and Postgres rate limits per HMAC-hashed address | PR #87. Route and database tests on a local database, including "no token is ever logged"; migration applied to the dev database on 2026-12-01 |
| 5 | The public page `/passport#token`: verified skills with level, medal, outdated marker and month; the token only in a header; noindex and no-referrer | PR #88. Browser tests and screenshots; checked in the browser |
| 6 | Share links on mobile: create (label, expiry), shown once with a QR code (`qrcode` 1.5.4's pure-JS core drawn with `react-native-svg`), list, revoke, view counts | PR #89. Unit tests; checked on an iPhone |
| 7 | Docs, this summary and the Milestone 12 plan | This slice |

**Not done in M11a:** push notifications and the other development-build items (Milestone 11b); managing share links on the web (mobile only, by decision). **Before production:** `RATE_LIMIT_HASH_KEY` and a stable public web address for share links (both under Milestone 16).

## Milestone 13 plan (decided 2026-12-16)

AI evaluation of written answers, with human review. Makes short answer and scenario questions takeable. Slices 1 (PR #102; its migration is not yet applied to the dev database) and 2 (PR #103) are merged, and slice 3 is built, behind the `WRITTEN_ANSWERS_TAKEABLE` switch, which stays off until slice 5.

### Decisions

1. **Question types:** short answer and scenario, answered in text. Practical tasks (files, links, code) stay not takeable.
2. **Where:** only in company-owned assessments (public or invite-only), because reviewers come from the owning company. Platform-owned public assessments stay objective.
3. **Review:** every written answer is reviewed by a person before it counts. Nothing is ever approved automatically.
4. **Written results count toward the invitation result only, never the public Skill Passport** (changed from the first plan): a company's reviewer must not be able to change a candidate's public passport. The database refuses any evaluation but an automatic one as verified score evidence. Objective questions in a mixed assessment still feed the passport as today (`auto-v1`).
5. **Reviewers read written answers:** only reviewers (the owning company's REVIEWER role, owners and admins), and the accept preview says so before the candidate accepts.
6. **Gemini:** the paid tier, with no training on the data, before any real candidate answer; the free tier for demo and test data only.
7. **Scale:** each expected criterion is met (1), partly met (0.5) or not met (0); a question's score is the average. The numbers come from code, never from the AI.
8. **Retention:** written answer text and quotes are erased 12 months after the result is final; scores stay.
9. **The candidate sees** per-skill results and that written answers were evaluated by AI against fixed criteria and checked by a person; per-criterion detail on a data-access request.
10. **Limits:** at most 10 written questions per assessment; answers up to 1,500 characters (short answer) and 4,000 (scenario); 200 evaluations per company per day; 3 running per company; a global daily cap.
11. **Review deadline:** none automatic; the invitation waits, and reviewers are reminded after 3 days.
12. **Phone drafts** of long answers are kept in files in the app's private storage and deleted on submit, instead of the secure store.

13. **Unanswered written questions** (decided 2026-12-16): an unanswered or empty written question counts as 0 for its skill, is scored by code, and is not sent to the AI or a reviewer; slices 3 and 4 must implement that.

### Slices

Slices 1 to 5 are the core; 6 to 8 are decided after them.

1. **Engine and data:** the judgement scale and scoring math (`written.ts` in `packages/assessment-engine`: a question's score, and the invitation result per skill and overall from the automatic part plus reviewed written scores), the limits, a readiness rule (at most 10 written questions), and migration `20261217100000_written_answer_judgements` (judgements per criterion, their rules, one AI evaluation per attempt, and only automatic evaluations as verified score evidence). No passport formula change: `auto-v1` stays and keeps counting objective questions only.
2. **The AI evaluator** in `packages/ai`: prompt, schema, validate and repair, the quote check, injection tests, the mock, and an agreement script for a human-graded set. Built: see [AI evaluation of written answers](assessments.md#ai-evaluation-of-written-answers-milestone-13). Decided 2026-12-16: a separate `GEMINI_EVAL_MODEL` with no fallback; a bad quote after the one repair fails the run; weighted kappa 0.6 on the 30-case pilot set as a first sanity bar, not proof of accuracy. The script has not been run against Gemini.
3. **Taking written questions:** the takeable rule, attempt and submit with the length limits, text answers on web and mobile, phone drafts in files. Built: see [Written answers](assessments.md#written-answers-milestone-13-slice-3). Decided 2026-12-16: the switch is off by default; nothing is shown until the final result; one file store for all phone drafts; length in JavaScript units after cleaning. Sending and starting invitations follow the same takeable rule.
4. **The evaluation pipeline:** an AI job after submit, retries, failure to manual review, limits and cost. It writes the AI evaluation and its judgements only; it never calls `recordVerifiedSkillScore` for written answers, and the automatic evaluation of the objective part feeds the passport as today.
5. **Human review**, with the company-side changes from slice 7: the review queue on the web (approve, change a judgement with a reason, score failed evaluations by hand), a correction as a new evaluation superseding the AI one, and the invitation result frozen only after approval, from `combinedSkillResults`. No verified score recalculation. The accept preview says reviewers read written answers, and "how this score was produced" covers written answers.
6. Candidate side: pending and review states, the explanation, re-review requests, notifications.
7. (Moved into slice 5.)
8. Docs, privacy notice text, STATUS and a demo written screening.

**Left out for now:** practical tasks; AI-text detection (never); written questions in platform-owned assessments; question pools, per-question timers and behaviour flags; suggested interview questions; voice answers; AI evaluation without review.

## Milestone 12 plan (decided 2026-12-01)

Discovery and invitations: closes loop step 2 (a company invites a candidate to an assessment) and step 6 for invited candidates (the company sees their result). Built; see the [summary](#milestone-12-summary) below.

### Decided 2026-12-01

1. **Who can be discovered:** only candidates who switched on "discoverable" (off by default), and only by **verified** companies.
2. **What discovery shows:** the candidate view exactly as verified companies see it today (`getCandidateView`), plus a **live fit** for a job the company picks. Nothing hidden is ever shown or used.
3. **Who invites:** owners, admins and recruiters (the `recruit` role set).
4. **Deadline:** required; 14 days by default, between 3 and 30 days.
5. **Passing score:** optional, and shown to the candidate before they accept.
6. **What the company sees of the result:** the overall score, pass or fail against the passing score, and the resulting level and medal for that assessment's skill. No per-question answers. The accept dialog says exactly what the company will see, like the apply preview.
7. **Inviting again:** one open invitation per candidate and assessment; after a decline the company waits 30 days, after an expiry 7 days.
8. **Saved candidates** are private to the company, and the candidate is **never told** they were saved: no notification, and no endpoint shows a candidate who saved them.
9. **Invitation rate limit:** at most **30 assessment invitations per company per rolling 24 hours** (confirmed 2026-12-01), refused with `RATE_LIMITED`.

### Slices

1. **Data:** `AssessmentInvitation` (company, assessment, candidate, status, deadline, optional passing score, the consent record of what the company will see, dates) and `SavedCandidate` (company, candidate, who saved, date). Database rules: one open invitation per candidate and assessment, the 30 and 7 day waits, allowed status changes (PENDING → ACCEPTED, DECLINED or EXPIRED; ACCEPTED → COMPLETED or EXPIRED), deadline 3 to 30 days, only verified companies and their own published assessments. Database tests.
2. **Discovery API:** discoverable candidates through `getCandidateView`, ranked by live fit for a chosen job, with filters (skills, location, availability); save and unsave. Route tests, including that hidden sections never change the ranking and that saving tells the candidate nothing.
3. **Invitations API:** invite (role-checked, rate-limited, audited), the candidate's invitations, the accept preview (exactly what the company will see), accept and decline, expiry; in-app notifications both ways. Route tests.
4. **Results for the company:** for one invitation only, after the candidate finishes: overall score, pass or fail, level and medal for the skill. Route tests that nothing else leaks.
5. **Web:** discovery with the job picker and fit, saved candidates, an invite dialog (deadline, passing score), invitations per assessment with status and results. Browser tests and screenshots.
6. **Mobile:** invitations in "what to do next" and notifications; the accept screen with the preview, the deadline and the passing score; accept leads into the usual take flow. iPhone check.
7. **Docs, demo data and an M12 summary.**

### Milestone 12 summary

Done on 2026-12-16, in PRs #91 to #98, plus this slice. PR numbers checked against the merge commits.

| Slice | What | Evidence |
|---|---|---|
| 1 | Data: `AssessmentInvitation` and `SavedCandidate`, with database rules (one open invitation per candidate and assessment, the 30 and 7 day waits, allowed status changes, deadline 3 to 30 days, verified companies and their own published assessments only) in `20261205100000_assessment_invitations` | PR #91. Database tests on a local database |
| 2 | Discovery API: discoverable candidates through `getCandidateView`, filters, ranking by live fit for a chosen job, save and unsave, 60 reads per company per minute | PR #92. Route tests on a local database, including that hidden sections never change the ranking and that saving tells the candidate nothing |
| 3 | Invitations API: invite (role-checked, at most 30 per 24 hours, audited), the accept preview and its fingerprint, accept, decline, cancel, lazy expiry, in-app notifications both ways; visibility and cancel rules in `20261206100000_invitation_cancel_visibility` | PR #93. Route and database tests on a local database |
| 4 | Results for the company: frozen at completion, only the consented parts, one consent guard for list and detail, reads audited | PR #94. Route tests that nothing else leaks |
| 5 | Web: Discover with the job picker and fit, saved candidates, the invite dialog, invitations with status and results; then fixes to dialog paging, avatar initials, labels and rows | PRs #95 and #96. Browser tests and screenshots |
| 6 | Mobile: invitations in "what to do next" and notifications, the accept screen with the preview, deadline and passing score, then the usual take flow | PR #98. Unit tests; checked on an iPhone (invite from the web, accept, take and submit on the phone) |
| — | Assessment integrity analysis (`docs/assessment-integrity.md`) | PR #97 |
| — | Integrity quick wins: question and choice order per attempt, a time limit required to take an assessment, "how this score was produced" on company results, and the accept preview saying the company sees how the test was run | PRs #99 and #100. Unit, database, route and browser tests |
| 7 | A company's own active or suspended members are not candidates for it (not in Discover or the saved list, cannot be saved or invited; database rule `20261207100000_invitation_not_own_members`); demo invitations at every status; "how to demo invitations"; docs and this summary | This slice. Database and route tests on a local database. The migration is applied to the dev database only after this slice is merged |

**Not done in M12:** comparing candidates side by side; push notifications for invitations (Milestone 11b, needs a development build); invitations to assessments with written questions (they can't be taken until Milestone 13); "how this score was produced" on verified skills outside invitation results; search and filters in the candidates' job feed; discovery and inviting on mobile (company features are web only by design). To try invitations, use two accounts: see "How to demo invitations" in [assessments.md](assessments.md#invitations-milestone-12).

## Milestone 10 plan (decided 2026-11-30)

Applications, following [the 2026-11-28 plan](#plan-jobs-fit-score-and-a-mobile-first-app-decided-2026-11-28). All eight slices are built; see the [summary](#milestone-10-summary) and [jobs.md](jobs.md).

### Already decided (2026-11-28)

- One application per job and candidate. Statuses: submitted, viewed, shortlisted, declined, withdrawn.
- The company sees a **fit snapshot with its date and version**, taken when the candidate applies; the candidate keeps seeing a live fit.
- The company-side fit uses **only what `getCandidateView` shows**, so it can never reveal hidden skills or location. Fit is advisory: no automatic rejection, no hiding below a cutoff, and the company screen says so.
- One-tap apply shows the candidate what the company will see under their privacy settings.
- Notifications are in-app, with IDs only in their payloads (`APPLICATION_UPDATE`). Push comes in Milestone 11.

### Decided 2026-11-30

1. **What applying shares:** applying is consent to show **that company, for that application only**, the profile as `getCandidateView` shows it to verified companies, even if the profile is otherwise private. Before confirming, the preview lists **exactly** what the company will see, and the candidate must confirm. A **consent record** (the date and what was shown) is stored with the application.
2. **Which fit is snapshotted:** the fit computed from the company's view, shown to the candidate in the preview before applying.
3. **Who changes statuses:** owners, admins and recruiters (the `recruit` role set). "Viewed" is set automatically the first time a member opens the application. Declined and withdrawn are final.
4. **Applying again:** not after withdrawing or being declined: one application per job and candidate.
5. **Closed and paused jobs:** no new applications; existing ones stay readable for the company and the candidate.
6. **Who gets notified:** the candidate on shortlisted and declined (not on viewed); company members with the `recruit` roles on each new application.
7. **Viewed is not shown to the candidate** (decided 2026-12-01): their applications read SUBMITTED until shortlisted, declined or withdrawn, and the API does not send them when a company opened it.

### Slices

1. **Schema and repository:** `JobApplication` (job, candidate, status, fit snapshot with version, breakdown and date, and the consent record: when and exactly what was shown). Database rules: one per job and candidate, only open jobs of verified companies at insert, allowed status transitions, the snapshot never changes. `APPLICATION_UPDATE` notifications. Database tests.
2. **Company-view fit:** a pure function in `packages/shared` that builds fit inputs from what `getCandidateView` returns, with tests that hidden skills and location never change the result.
3. **Candidate API:** preview (what the company will see and the fit it gets), apply, withdraw, my applications.
4. **Company API:** applicants per job through `getCandidateView` with the snapshot, one application, status changes (role-checked, audited), "viewed" set on first open.
5. **In-app notifications:** list and mark read, on web and mobile (today there is no notification screen).
6. **Mobile:** apply from job detail with the preview, "Applied" in the Jobs tab with statuses, withdraw.
7. **Web:** applicants table per job (status filter, snapshot date and fit, the advisory note), application detail with the snapshot breakdown, status actions.
8. **Docs, demo applications and an M10 summary.**

### Milestone 10 summary

Done on 2026-12-01, in PRs #74 to #80, plus this slice. Details in [jobs.md](jobs.md).

| Slice | What | Evidence |
|---|---|---|
| 1 | `JobApplication` with the fit snapshot and consent record; one per job and candidate, open jobs of verified companies only, allowed transitions and a frozen snapshot enforced in the database; `APPLICATION_UPDATE` notifications | PR #74. Database tests in CI |
| 2 | Company-view fit in `packages/shared`, from what `getCandidateView` shows only | PR #75. Unit tests that hidden skills and location never change it; a database test through the real view |
| 3 | Candidate API: preview (exactly what the company sees and its fit), apply with an explicit confirmation of that preview (`PREVIEW_CHANGED` otherwise), withdraw, my applications | PR #76. Route tests |
| 4 | Company API: applicants per job and one application, never more than the consent record minus what was hidden since; viewed on first open; shortlist and decline, audited and notified | PR #77. Rule tests for every settings combination; route tests |
| 5 | In-app notifications on web and mobile: list, mark read, unread count, each opening its screen | PR #78. Route and database tests on a local database; browser tests; checked on an iPhone and the web |
| 6 | Mobile: apply from job detail with the preview and a confirmation, the Applied view, withdraw. Candidates are not told when a company opens their application (decided 2026-12-01) | PR #79. Helper unit tests, route tests; checked on an iPhone (iOS, Expo Go) |
| 7 | Web: applicants table with a status filter and the advisory note, application detail with the dated fit and everything shared, shortlist and decline | PR #80. Browser tests (API mocked); checked by hand on the web |
| 8 | Demo applications: six demo candidates with no sign-in apply to the demo jobs through the same consent and fit code as the API, one per status; docs and this summary | This slice. Unit tests; database test in CI (the local PGlite server cannot run it, see below) |

Also in M10: sign-in on Android in Expo Go is parked as a known limitation ([authentication.md](authentication.md#known-limitation-sign-in-on-android-in-expo-go)); the web header fits a 360 px phone with the bell.

**Not done in M10:** push notifications (Milestone 11); comparing applicants side by side and notes on applicants (not scheduled); results for invited candidates (Milestone 12). A **privacy impact note** for fit is still required before launch (Milestone 16). The local `prisma dev` server (PGlite) drops the connection on some profile queries, so several database tests, including the demo-applications test, only run in CI's PostgreSQL.

## Milestone 7 plan

Decisions (2026-11-25):
- **Scoring is automatic only**, for multiple choice, true/false and multiple select. Only assessments that are fully objective can be taken. Multiple select is all or nothing. AI-assisted scoring with human review is Milestone 13 (Milestone 12 before the 2026-11-28 reorder).
- Scoring runs server-side after submit, from stored answers only. The result endpoint re-triggers it if a submitted attempt still has no evaluation after about a minute; idempotency prevents duplicates.
- Time limit from `durationMinutes`, otherwise `attemptTtlHours`, otherwise 24 hours, judged by the server. Retakes up to `maxAttempts`; the most recent completed attempt per assessment counts.
- Starting an attempt requires a candidate profile; without one the API refuses with `profile_required` and the app asks the candidate to create a profile first.
- Every attempt counts toward `maxAttempts`, including expired and abandoned ones, so nobody can look at the questions and then retake.
- Submissions get a 30-second grace period after the deadline, on the server only. The phone shows the exact deadline.
- The Take screen asks for confirmation before starting: the timer starts now, and this uses 1 of N attempts.
- No pass threshold in Milestone 7.
- Formula `auto-v1`: difficulty-weighted average; confidence = min(100, 5 × answered questions). A level label (Beginner < 40 ≤ Intermediate < 60 ≤ Advanced < 80 ≤ Expert) is shown only when confidence ≥ 50; below that, "more assessments needed".
- Candidates see overall and per-skill scores after submitting, never the correct answers.
- Candidates pick from published `PUBLIC` assessments. Companies get no access to attempts or results until Milestone 10 (since the 2026-11-28 reorder: applicants in M10, invited candidates in M12).

| # | Slice | Status |
|---|---|---|
| 1 | Pure scoring function `scoreObjectiveAttempt` (`assessment-engine`) | ✅ `432aa97`, tests ran |
| 2 | Formula `auto-v1` and level labels (`assessment-engine`, `shared`) | ✅ `eb636e5`, tests ran |
| 3 | Migration: `AUTOMATIC` evaluator type with its CHECK constraint | ✅ `9e812f1`, database tests passed in CI #8 and #9 |
| 4 | `recordVerifiedSkillScore` runs inside an existing transaction | ✅ `b153b9f`, database tests passed in CI #13 |
| 5 | Validation schemas for start, answers and result (no answer fields) | ✅ `be82b0f`, tests ran |
| 6 | Repository: list takeable assessments, start an attempt (profile required), candidate view | ✅ `1de3f5c`, database tests passed in CI #13 |
| 7 | API: list, start, read an attempt | ✅ `fb4f6f2`, route tests passed in CI #13 |
| 8 | Repository and API: submit, with a 30-second server-side grace period | ✅ `b21fdcc`, database and route tests passed in CI #13 |
| 9 | `scoreAttempt`: evaluation, criterion scores, verified score, in one transaction. Adds `evaluation_skill_results` (decided 2026-11-25: per-skill results are stored, not re-scored from old answers). A criterion linked to a skill gets that skill's percentage, any other the overall one; rubric weights do not affect automatic scores | ✅ `d186576`, `09906fc`, PR #8, CI green |
| 10 | Result endpoint, lazy expiry, re-trigger after about a minute. Decided 2026-11-26: a permanent scoring error (such as an unreadable question) is recorded as a `FAILED` evaluation and the result state is `failed`, with no retry; a temporary error records nothing and is retried | ✅ `9bd1564`, CI green |
| 11 | api-client methods | ✅ `e57b872`, PR #10, CI green |
| 12 | **Dev-only demo seed:** a demo company and 2–3 published, fully objective `PUBLIC` assessments (multiple choice, true/false, multiple select; a couple of skills; mixed difficulty) for testing on a phone. Refuses to run unless the database is local or a Neon branch named explicitly by ID that the server confirms is not `main`, and always when `NODE_ENV=production`. Database test: running it twice creates no duplicates, and the guard refuses unsafe targets | ✅ `95c638f`, PR #10, CI green; run on the dev database 2026-11-26 |
| 13 | Mobile: browse assessments | ✅ `7e21dfd`, PR #11; checked on an iPhone (iOS, Expo Go) with the demo data |
| 14 | Mobile: take an assessment. Confirm before starting ("the timer starts now, this uses 1 of N attempts") | ✅ `5d5a244`, PR #12; used on an iPhone (iOS, Expo Go) in the slice 15 check |
| 15 | Mobile: result screen and Skill Passport changes | `5fb469b`. Checked on an iPhone (iOS, Expo Go) 2026-11-26: JavaScript intermediate 10/10 answered, result shown; Skill Passport shows JavaScript level Intermediate (score 50/100, confidence 50%), TypeScript and React "More assessments needed". Combining checked the same day: JavaScript basics 60% (3/5, weight 1.0) plus the latest JavaScript intermediate retake 60% (6/10, weight 1.2) gave score 60, confidence 75% and 2 evidence items, as `auto-v1` predicts |
| 16 | Navigation, mobile and web: show company authoring only to company members, under a "Company" section; for candidates, "Assessments" means browse and take. Today candidates who open "Assessments" see "You are not a member of a company yet." (found on the phone, 2026-11-26) | ✅ `c9e7960`, PR #16; the Company section was confirmed on a member account after the demo-member seed (`93718d8`) |
| 17 | Web: browse assessments (as slice 13). Also add the "Level" row (or "More assessments needed") to the web Skill Passport, which mobile already has | ✅ `665bc19`, PR #22; browser tests ran |
| 18 | Web: take an assessment, with the same confirmation (as slice 14), including "the timer keeps running" | ✅ `81b6ab1`, PR #23; browser tests ran |
| 19 | Web: result screen with the Skill Passport level per skill (as slice 15) | ✅ `a2cfa51`, PR #24; browser tests ran |
| 20 | Authoring notice, web and mobile: when a company publishes (or views) an assessment that contains short-answer, scenario or practical questions, say that candidates cannot take it yet, because automatic scoring covers only multiple choice, true/false and multiple select until AI evaluation with human review (Milestone 12). Today such an assessment publishes without a warning and silently never appears to candidates | ✅ `37af798`, PR #44; checked on the web and an iPhone |
| 21 | Docs: `assessments.md`, `PROGRES.md`, this file | ✅ `PROGRES.md` and this file (PR #43), `assessments.md` taking, scoring, medals and the authoring notice (this slice) |

### Design restyle and skill medals (done 2026-11-28)

Not part of the original Milestone 7 slices; done alongside them so the candidate loop could be tried on a phone and on the web. Every restyle step was checked in a browser (light, dark, 360 px) and, where it touches mobile, on an iPhone (iOS, Expo Go). Android is not verified.

| Step | What | PRs |
|---|---|---|
| 1 | Light-first design system, logo, landing page | #29, #30 |
| 2 | Web signed-in shell: navy sidebar, light header | #31 |
| 3 | Candidate Home on web; mobile bottom tabs, welcome and Home | #32, #33 |
| 4 | Skill Passport, and Take (list, attempt, result), web and mobile | #34, #35 |
| 5 | Profile and Privacy (5c), Account and settings (5d), company Assessments list and generation (5e), wizard and editor on web (5f) | #37, #38, #39, #42 |

- **Skill medals** (PR #36): gold from a verified score of 80 (Expert), silver from 60 (Advanced), bronze from 40 (Intermediate), only at confidence 50 or more, so a medal always matches the level (`skillMedal` in `packages/shared`). Display only; nothing is stored. Shown on the Skill Passport, Home, results, the owner's Profile, and in the privacy preview only when verified skills are shown. Demo assessments that can reach a medal in one attempt: PR #41.
- **Fix found during 5e** (PR #40): the editor showed a generic error for assessments whose rubric criteria have no description or scoring guidance (all demo assessments). The detail response now allows empty text there, and an unreadable response gets its own message.

### Follow-ups (not in a milestone slice yet)

- **Question dialog** in the web editor is not restyled (left out of 5f to keep it small).
- ~~**Company picker**~~: done in PR #54 (real company names).
- **Delete account and data export** (GDPR): only the candidate profile can be deleted today; listed under Milestone 16.
- **Toasts**: still none on either platform (Milestone 16).
- **"No connection" message on a phone** after the offline branches merged: see the next section.
- **Dependency update slice**: Expo packages behind the SDK, `expo-network` pinned, and the audit findings listed in `PROGRES.md`.
- **Tab bar shrink on scroll (iOS)**: could not be made to work in Expo Go (no test shrank it on an iPhone, 2026-11-30), so the bar stays full size. It needs a development build made with `RNS_GAMMA_ENABLED=1` and `ScrollViewMarker` around each tab's scroll view; see [design-system.md](design-system.md#known-limitation-the-tab-bar-does-not-shrink-on-scroll). Not planned while the app is tested in Expo Go.

### Loading, offline and timeouts (found on the phone, 2026-11-26)

- **Problem:** in airplane mode, mobile Edit profile showed skeletons forever. TanStack Query learns about connectivity from browser events, which React Native lacks, so it never knew the phone was offline, and the request never finished.
- **Request timeout** (`api-client-timeout`): every API request, including getting the session token, fails after 15 s with `TIMEOUT`, shown as the network error with Try again. Unit tests in `@skillprove/api-client`. **Checked on an iPhone (iOS, Expo Go) on 2026-11-26** (built from the timeout branch, without the offline message): in airplane mode, the Profile tab (profile overview) showed "This could not be loaded / SkillProve could not be reached" with Try again; back online, the profile loaded. Edit profile on that branch still has the bug slice A fixes (a failed load shows the create form), so it was not used for this check.
- **Offline state** (`mobile-profile-load-errors`): `expo-network` feeds TanStack's online manager, so offline queries pause and resume by themselves; the mobile profile editing screens show "No connection. Check your internet." with Try again, and the web shows it in the app shell. Failed loads no longer look like "no profile yet". Unit tests for `loadState` and the connectivity mapping; browser test for the web notice. The "No connection" message has **not yet been checked on a phone**; re-test once both branches are on `main`.
- **General mobile load state** (`mobile-load-states`): every mobile screen uses one loading / offline / error component. **Checked on an iPhone (iOS, Expo Go) on 2026-11-26:** in airplane mode, Profile, Assessments and Skill Passport showed "This could not be loaded / SkillProve could not be reached" with Try again instead of loading forever, but **not** the "No connection" message, so iOS airplane mode is not yet detected as offline. **Re-tested the same day after reloading the app:** Skill Passport, Assessments and Profile showed "No connection. Check your internet." (the query was paused and TanStack knew the phone was offline). The first failure was a stale bundle: the app had not been reloaded after the change. Whether the screens loaded by themselves after airplane mode was turned off was not reported.
- **Phone testing is on iOS:** the manual phone checks in this section were done on an iPhone with Expo Go. Android is not verified.
