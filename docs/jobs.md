# Jobs (Milestone 9)

Companies post jobs and candidates see how well they fit, with an explanation. The plan, the decisions and the `fit-v1` formula are in [STATUS.md](STATUS.md#milestone-9-plan-decided-2026-11-29). This page covers what is built so far: the company jobs API (slice 3). The candidate feed, the web editor and the mobile screens come in later slices.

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
| `GET /companies/:id/jobs` (optional `?status=DRAFT\|OPEN\|PAUSED\|CLOSED`) | members |
| `POST /companies/:id/jobs` | owners, admins, recruiters |
| `GET /companies/:id/jobs/:jobId` | members |
| `PUT /companies/:id/jobs/:jobId` (with `expectedUpdatedAt`) | owners, admins, recruiters |
| `POST /companies/:id/jobs/:jobId/publish` | owners, admins |
| `POST /companies/:id/jobs/:jobId/close` | owners, admins |

Another company's job, or a malformed ID, is 404.

## Errors

| Code | Status | When |
|---|---|---|
| `COMPANY_UNVERIFIED` | 403 | Publishing before the company is verified |
| `JOB_REQUIRED_SKILL` | 409 | Publishing, or editing a published job, without a required skill |
| `JOB_LOCATION_REQUIRED` | 409 | Publishing, or editing a published job, without remote or a city and country |
| `JOB_CLOSED` | 409 | Editing, publishing or closing a closed job |
| `CONFLICT` | 409 | A stale edit (someone saved first), or publishing a job that is no longer a draft |
| `BAD_REQUEST` | 400 | Invalid fields, with a validation key per field (for example `salaryMax: "salaryRange"`) |
| `FORBIDDEN` | 403 | A recruiter publishing or closing, or a viewer or reviewer creating or editing |

Each code has a message in Albanian and English (`errors.*` in `@skillprove/shared/i18n`), mapped by `errorMessageKey` in the api-client.
