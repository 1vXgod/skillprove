# Jobs (Milestone 9)

Companies post jobs and candidates see how well they fit, with an explanation. The plan, the decisions and the `fit-v1` formula are in [STATUS.md](STATUS.md#milestone-9-plan-decided-2026-11-29). Milestone 9 is done: the company jobs API and web editor, the candidate jobs API and the mobile jobs feed and job detail. What is not built yet is listed at the end.

## Rules

- **Who:** owners, admins and recruiters create and edit jobs; only **owners and admins publish and close** them. Every active member can read the company's jobs, drafts included.
- **Drafts first:** a job is created as a draft, which may leave the location empty.
- **Publishing needs** a **verified** company (see [companies.md](companies.md#verification)), at least one **required** skill, and **remote or a city with its country** (there is no default location). Publishing is audited.
- **Paused:** if the company loses its verification, its open jobs are paused (hidden from candidates, data kept) and reopen when it is verified again. A database trigger does this, however the status changes.
- **Closed is final:** a closed job cannot change or reopen. A draft can be closed too.
- **Edits** carry `expectedUpdatedAt`, so two people editing the same job do not overwrite each other. A published job must keep a required skill and its location.
- **Salary** is information for candidates only and never part of fit. Either no salary at all, or an amount with its currency and period; the minimum cannot be above the maximum.
- The same rules are checked by the database (migrations `20261201100000_job_posts` and `20261202100000_job_posts_closed_drafts`; see [database.md](database.md)).

## Company endpoints

All under `/api/v1`, all signed in.

| Method and path | Who |
|---|---|
| `GET /companies/:id/jobs` (optional `?status=DRAFT\|OPEN\|PAUSED\|CLOSED`) | members. Each job has `applicants: { total, new }`: applications not withdrawn, and those not yet opened |
| `POST /companies/:id/jobs` | owners, admins, recruiters |
| `GET /companies/:id/jobs/:jobId` | members |
| `PUT /companies/:id/jobs/:jobId` (with `expectedUpdatedAt`) | owners, admins, recruiters |
| `POST /companies/:id/jobs/:jobId/publish` | owners, admins |
| `POST /companies/:id/jobs/:jobId/close` | owners, admins |
| `GET /companies/:id/jobs/:jobId/applications` | owners, admins, recruiters. Milestone 10: each applicant's status and dates, name and fit (both null once withdrawn) |
| `GET /companies/:id/applications/:applicationId` | owners, admins, recruiters. What the candidate shared when applying (`shared.consentedAt`), with every section hidden since blanked, never more than that record; the fit snapshot with its date and version, minus details from sections hidden since. The first open marks it viewed (audited; the candidate is not told). Once withdrawn: status and dates only |
| `POST /companies/:id/applications/:applicationId/shortlist`, `.../decline` | owners, admins, recruiters. Audited; the candidate is notified. Declined is final (`APPLICATION_FINAL`) |

Another company's job, or a malformed ID, is 404.

## Candidate endpoints

All signed in; there are no public job pages. Candidates only ever see **open** jobs of verified companies: drafts, paused and closed jobs are 404.

| Method and path | What |
|---|---|
| `GET /jobs` (`?cursor=`, `?limit=` 1–50, default 20) | Open jobs ranked by the user's live fit, highest first (newest first on a tie). `nextCursor` is the position for the next page |
| `GET /jobs/:jobId` | The job with its fit explained (per skill and logistics), what would raise it, and whether it is saved and its company followed |
| `POST` / `DELETE /jobs/:jobId/save` | Save or unsave an open job (private; at most 200) |
| `GET /me/saved-jobs` | Saved jobs that are still open, newest saved first, each with its fit |
| `POST` / `DELETE /companies/:id/follow` | Follow or unfollow any company (no membership needed) |
| `GET /companies/:id/followers` | Members only: `{ count }`. No endpoint returns who follows |
| `GET /jobs/:jobId/apply` | Milestone 10. Before applying: exactly what the company will see (`shown`: the profile as verified companies see it under the candidate's settings, also when it is otherwise private) and the fit it will get (from that view only), with a `previewId`. 404 unless open; `PROFILE_REQUIRED` without a profile |
| `POST /jobs/:jobId/apply` | `{ confirm: true, previewId }`. Stores the fit snapshot and the consent record (when, and exactly what the preview showed; shared with this company for this application only). `PREVIEW_CHANGED` if what the company would see changed since the preview, `ALREADY_APPLIED` (also after withdrawing), `JOB_NOT_OPEN` |
| `GET /me/applications` | The user's applications, newest first, with status, the fit the company got and its date. A company opening one is not shown: VIEWED reads as SUBMITTED, and there is no `viewedAt` (decided 2026-12-01) |
| `POST /me/applications/:id/withdraw` | Final; `APPLICATION_FINAL` if already declined or withdrawn |

### How fit is computed here

- **Live:** computed on each request from the candidate's current data, with `fit-v1` ([the formula](STATUS.md#fit-formula-fit-v1-to-be-tuned)); every result carries its version. Companies will see a dated snapshot taken when someone applies (Milestone 10), never the live number.
- **Inputs, and only these:** the candidate's verified skill scores and self-reported skill levels, their city and country, and their preferred work modes and employment types (empty counts half). Name, photo, headline, biography, education, experience, profile languages, contact details and salary expectations are never read for fit (`loadFitCandidate`, with a test that changing them leaves the inputs unchanged).
- **What would raise it:** each skill below full credit with the points it would add if verified at the job's minimum level, linked to an assessment the user can take now (published, public, fully objective, with attempts left or one in progress) when one exists.
- **Ranking limit:** the feed ranks the 500 newest open jobs. That is plenty for the first market; search and filters come with Milestone 12.
- **The fit a company gets** (Milestone 10, used for the snapshot stored when a candidate applies): `companyViewFit` in `packages/shared/src/company-fit.ts` builds the inputs only from the profile as the company sees it (`getCandidateView` or `getProfilePreview`). A hidden location counts as no location, and hidden verified skills leave only the self-reported levels, so it can never reveal what the candidate hid. Tested in `company-fit.test.ts` (including 300 seeded profiles that differ only in hidden data) and through the real view in `company-view-fit.db.test.ts`.

## Web editor (companies)

`/jobs` on the company dashboard. Components in `apps/web/src/components/jobs/`.

- **List:** every job of the company with a status filter (all, draft, open, paused, closed), location, employment type, number of required skills and the relevant date. Paused jobs say why they are hidden. "New job" for owners, admins and recruiters; other roles see that they can only view.
- **Not verified yet:** a notice on the list and on each job, worded per status (not verified, pending, rejected), linking to the Verification tab. Drafts are fine; publishing waits.
- **Editor** (`/jobs/new`, `/jobs/:id`): details, location, skills, salary.
  - Work arrangement has no default; the remote-or-city rule is written next to it.
  - The skill picker searches the catalogue (with each skill's category); each skill is required or optional with a minimum level, up to 20.
  - Salary is labelled as information only.
  - Drafts show a "Before publishing" checklist from `jobPublishIssues` in `packages/shared` (verified company, a required skill, remote or a city). Publish stays disabled until it is complete and saved.
  - Publish and Close are for owners and admins, each behind a confirmation. Recruiters edit; viewers and reviewers read. Closed jobs are read-only, and open jobs warn that saving changes the live post.
  - Saves send `expectedUpdatedAt`; a conflict shows a message instead of overwriting.
- Browser tests: `apps/web/e2e/jobs.spec.ts`, with the API mocked.

## Applicants on the web (companies)

Milestone 10, slice 7. Owners, admins and recruiters only; viewers and reviewers get no Applicants tab, and the pages say they cannot see applicants (the API refuses them anyway). Components in `apps/web/src/components/applicants/`.

- **Job list:** each published job shows "N applicants · M new" ("new" = nobody in the company has opened it yet), linking to its applicants.
- **Tabs:** `/jobs/:id` (the job) and `/jobs/:id/applications` (its applicants) are separate pages under tab-style links.
- **Applicants** (`/jobs/:id/applications`): newest first, with a status filter (all, new, viewed, shortlisted, declined, withdrawn). Each row has the name, the fit snapshot (number, bar and its date), the status and the applied date; unopened ones are marked. A note says fit is a guide: no one is turned down or hidden because of it. A withdrawn applicant shows as "Withdrawn applicant" with no name or fit. On phones the rows stack.
- **Application** (`/jobs/:id/applications/:applicationId`): opening it marks it viewed (the API does this, audited, without telling the candidate), and the list's counts refresh.
  - Name, status and every date (applied, first opened, shortlisted, declined, withdrew).
  - **Shortlist** (submitted or viewed) and **Decline** (submitted, viewed or shortlisted; asks first, because it is final). Both notify the candidate. `canShortlist` and `canDecline` in `packages/shared` match the database rules.
  - **Fit when they applied:** the number, its date and version, the guide note, the three parts with weights, each skill's evidence, level and credit, and the logistics matches. Details from sections the candidate has hidden since read "Hidden by the candidate since applying".
  - **What the candidate shared:** the date it was shared, then every recorded section: headline, bio, interests, availability, location, contact (email and phone as links), experience with descriptions, education, certificates, portfolio with links, languages, self-reported and verified skills. Sections not shared say so. Only http(s) addresses become links, opened with `noopener noreferrer nofollow`.
  - **Withdrawn:** only the status and dates, with a note that the profile is no longer shared.
- New-application notifications open the application itself.
- Browser tests in `apps/web/e2e/jobs.spec.ts` (list and filter, empty, viewer and reviewer refused, detail, shortlist, decline with confirmation, withdrawn, links, 360 px), with the API mocked.

## In-app notifications

Milestone 10, slice 5. Every notification type, not only applications: company invitations, verification decisions, new applications (to owners, admins and recruiters), and shortlisted or declined (to the candidate). They are written in the same transaction as what they report, with a translation key and IDs only.

| Method and path | What |
|---|---|
| `GET /me/notifications` (`?cursor=`, `?limit=` 1–50, default 20) | The user's own, newest first. Each has `message` (the key under `notifications.*`), `target` (where it leads), `readAt` and `createdAt`, plus `unreadCount` for all of them. The stored payload is never sent. A cursor that is not the user's gives an empty page |
| `POST /me/notifications/:id/read` | Marks one read; repeating keeps the first time. Anyone else's is `NOT_FOUND` |
| `POST /me/notifications/read-all` | Marks all the user's unread ones read |

- `presentNotification` in `packages/shared` turns a stored row into the message and target. An unknown template, or a payload without the expected IDs, gives `null`, and the apps show a generic line with no link rather than a raw key.
- **Web:** a bell in the header with the unread count (rechecked every minute and on focus), and `/notifications`. Opening one marks it read and goes to its page, switching to its company first. New applications open the application; a candidate's own application has no web page, so it says to use the app.
- **Mobile:** a bell next to Profile on every tab screen, and a Notifications screen. Invitations open Settings, verification the Company tab (on the first company), new applications the company's job, and the candidate's own applications their application screen.
- Push notifications are Milestone 11.
- Database and route tests ran against a local database. The web page has browser tests. Checked by hand on an iPhone (iOS, Expo Go) and the web on 2026-12-01; Android not verified.

## Mobile (candidates)

The **Jobs** tab, after Home. Screens in `apps/mobile/src/app/(tabs)/jobs.tsx` and `apps/mobile/src/app/jobs/` (`detail`, `apply`, `application`).

- **For you:** open jobs, best live fit first, with the fit number and bar on each card. Pull to refresh, and "Show more jobs" for the next page. A line says fit uses only skills and work preferences.
- **Saved:** saved jobs that are still open.
- **Applied:** the user's applications, newest first, with status (Submitted, Shortlisted, Declined, Withdrawn) and date, also for jobs that have closed since. Each opens its application.
- **Job detail:** the fit and its three parts with their weights; why (each skill's evidence, level and credit, and whether work arrangement, employment type and location match); what would raise it ("+N points", with **Take the assessment** where one exists, which opens the Skills tab's tests with its usual confirmation before an attempt starts); then the description, salary (information only), language and date. **Apply** and Save are fixed at the bottom; once applied, Apply becomes the application's status, which opens it. Follow and unfollow sit with the company.
- A closed or paused job shows that it is no longer open.
- **Apply** (Milestone 10, slice 6) opens a preview: every item the company will see (sections the candidate's settings keep from companies are marked "Not shared"), and the fit the company gets, with a note that it is a guide. **Apply and share** asks once more in a dialog, then sends the preview's `previewId`. If what the company would see changed in the meantime (`PREVIEW_CHANGED`), the preview reloads with a warning and nothing is sent. Without a profile it offers to create one.
- **Application:** status and dates, when the profile was shared, the fit the company got (taken when applying), a link to the job while it is open, and **Withdraw application** with a confirmation until it is declined or withdrawn.
- Checked by hand on an iPhone (iOS, Expo Go): the feed, saved jobs and job detail on 2026-11-30; applying, the Applied view and withdrawing on 2026-12-01. Their helpers have unit tests and the API has route tests; no automated screen tests. Android not verified.

## Demo jobs

`pnpm db:seed:demo` adds four open jobs to the demo company ("SkillProve Demo"): a hybrid frontend job in Prishtinë, a remote backend job, a part-time data analyst job in Prizren and a remote internship, in English and Albanian, with required and optional skills and with and without salary. Their skills overlap the demo assessments, so "raise your fit" links to something takeable.

Jobs can be open only for a verified company, so the seed marks **the demo company only** as VERIFIED, if it is not already. There is no verification request behind it (that would mean inventing a legal name and registration number); the change is recorded in the audit log as `company.demo_verified` by SYSTEM. Each job is created as a draft and then published, so the database's publishing rules check it, and the publish is audited as SYSTEM. A job already there is left alone, even if someone closed it. See [database.md](database.md#demo-data-development-only) for where the seed may run.

## Demo applications

`pnpm db:seed:demo` (development only, see [database.md](database.md#demo-data-development-only)) also adds six demo candidates and their applications to the demo jobs, so the applicants pages and notifications can be tried; with `DEMO_MEMBER_EMAIL` you are a member who can see them.

- The candidates have no sign-in (no Clerk subject), "(demo)" in their names, `.invalid` email addresses, and different privacy settings, from private to shared, so the application page shows shared and not-shared sections.
- Each applies through the same steps as the API: the consent record is their view as verified companies see it, and the fit snapshot is computed from that view alone. The demo company's owners, admins and recruiters get the usual new-application notifications.
- The applications end at every status: two submitted, one viewed, one shortlisted, one declined, one withdrawn. The company's steps are written by the seed and audited as SYSTEM with `source: demo_seed` (the demo company has no recruiter to act); the withdrawal goes through the candidate's own function. Demo candidates are not notified, since nobody can sign in as them.

## Not built yet

- **Following does not change the feed.** Candidates can follow and unfollow, and companies see a follower count, but the feed does not show followed companies' new jobs or assessments. The mobile screen says so. Not scheduled yet; it would fit the "what to do next" Home (Milestone 11).
- **Search and filters** in the feed wait for Milestone 12; the feed ranks the 500 newest open jobs.
- **Push notifications** for new jobs are Milestone 11.

## Errors

| Code | Status | When |
|---|---|---|
| `COMPANY_UNVERIFIED` | 403 | Publishing before the company is verified; discovery and saved candidates for an unverified company |
| `JOB_REQUIRED_SKILL` | 409 | Publishing, or editing a published job, without a required skill |
| `JOB_LOCATION_REQUIRED` | 409 | Publishing, or editing a published job, without remote or a city and country |
| `JOB_CLOSED` | 409 | Editing, publishing or closing a closed job |
| `CONFLICT` | 409 | A stale edit (someone saved first), or publishing a job that is no longer a draft |
| `BAD_REQUEST` | 400 | Invalid fields, with a validation key per field (for example `salaryMax: "salaryRange"`) |
| `FORBIDDEN` | 403 | A recruiter publishing or closing, or a viewer or reviewer creating or editing |

Each code has a message in Albanian and English (`errors.*` in `@skillprove/shared/i18n`), mapped by `errorMessageKey` in the api-client.
