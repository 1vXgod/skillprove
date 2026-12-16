# Companies (Milestone 8, done 2026-11-29)

Companies create assessments today and will post jobs (Milestone 9). This page covers creating a company, its team, invitations and verification. The web dashboard has the screens (Company settings, `/company/new` and the invite link `/invite/<token>`). The mobile app's Company tab is a read-only hub: the company with your role, its verification status (with the team's note after a rejection) and follower count, "Invitations for you" (also under Settings) and Leave company, then Jobs (with a status filter and a read-only job detail), Assessments, Team and, for owners and admins, pending Invitations as their own screens. The team, invitations and verification are managed on the web.

## Creating a company

- `POST /api/v1/companies` with a name (and optionally a description, website and country). The creator becomes its **OWNER**.
- Needs a **verified email** (403 `EMAIL_UNVERIFIED`) and allows **3 companies per user per 24 hours** (429 `RATE_LIMITED`).
- The slug comes from the name (Albanian marks dropped, "-2", "-3" … when taken) and owners and admins can change it.
- One account can be both a candidate and a company member.
- There is no logo yet (initials instead) and no company deletion until Milestone 15.

## Team

| Role | Can |
|---|---|
| OWNER | Everything, including making or removing owners and requesting verification |
| ADMIN | Edit the company profile, manage members and invitations, except anything involving an owner |
| RECRUITER | Create and publish assessments |
| REVIEWER | Read assessments (evaluation comes later) |
| VIEWER | Read assessments |

- Nobody changes, suspends or removes their own membership.
- A company always keeps **at least one active OWNER** (409 `LAST_OWNER`), also enforced by a database trigger (see [database.md](database.md)).
- Removing a member keeps the row (status REMOVED); a removed member can be invited again.
- **Anyone can leave** a company ("Leave company" in Company settings, `DELETE /companies/:id/members/me`), active or suspended, except the last active OWNER (409 `LAST_OWNER`: make someone else owner first). Leaving sets REMOVED with `removedAt`, audited as `company.member_left` with IDs only; coming back needs a new invitation.
- Deleting an account is never blocked. If it was the company's only active owner, the company is left without one, audited as `company.owner_missing`, until a platform administrator assigns another (follow-up in PROGRES.md).

## Invitations

- Owners and admins invite an email with a role; only an OWNER invites an OWNER.
- **No email is sent yet.** The API returns the invite link's token once and the inviter copies the link (`/invite/<token>` on the web). Only the token's SHA-256 is stored.
- Invitations expire after **7 days**; a company may have **50 pending** at a time; they can be revoked.
- The invitee must sign in with the **same verified email**. An invitee who already has an account also sees it under **Invitations for you** (Company settings and `/company/new` on the web) and can accept it there.

## Verification

Publishing jobs (Milestone 9) will need a **verified** company. Verification is checked **by hand by the SkillProve team**; the admin screens come in Milestone 15.

1. An **OWNER** submits the legal name, registration number (NUI), website and an email address on the company's website domain (`POST /api/v1/companies/:id/verification`). Free email providers are refused. The company becomes **PENDING**.
2. A team member reviews it with the checklist below and records the decision, either through the API (`POST /api/v1/admin/companies/:id/verification`, platform administrators only) or with the dev script.
3. The company becomes **VERIFIED** or **REJECTED**; its owners get an in-app notification. A rejection carries a note saying what to fix, and the owners can ask again.

Every request and decision is kept (`company_verification_requests`) and audited without the email or note.

### Checklist for the team

Approve only when every point holds. Otherwise reject with a short note saying what to fix; the owners see it, so keep personal data out of it.

1. **Registration number (NUI):** look it up in the Kosovo Business Registration Agency register (ARBK) at <https://arbk.rks-gov.net>. The business exists, is active, and its registered name matches the **legal name** given (see the example below).
   - ARBK shows two numbers. We ask for the **NUI** ("Numri unik identifikues"), the business's unique identification number. The **business number** ("Numri i biznesit") is a different number from the NUI and must not be used for verification. If an owner gave the business number instead, the NUI search finds nothing or another business: reject with a note asking for the NUI.
2. **Website:** it opens over https, belongs to the same business (name, address or NUI on the site) and is not a parked or placeholder page.
3. **Company-domain email:** the email's domain matches the website's (the API already refuses free providers and other domains). Send a short message to it, or use one you already have, and confirm someone at the company answers.
4. **Name on SkillProve:** the company's display name is not misleading (it does not impersonate another business).
5. **Nothing else is needed.** Do not ask for personal documents of the owners.

### Example ARBK lookup

Placeholders only; this is not a real business.

1. The request says: legal name **"Shembull Software SH.P.K."**, NUI **`81xxxxxxx`**.
2. Open <https://arbk.rks-gov.net> and search the business register by that **NUI** (search by name only if the NUI finds nothing, to see what went wrong).
3. In the result, check that:
   - the **NUI** shown is the one in the request (not the business number);
   - **"Statusi i biznesit"** is active (the search has a filter for it);
   - the **registered name** matches the legal name given, allowing for the form (SH.P.K., L.L.C. and so on) and Albanian letters (ë, ç).
4. Any mismatch: reject with a short note, such as "The NUI does not match the business register. Send the NUI, not the business number."

The lookup is done by hand in a browser. SkillProve does not fetch or scrape ARBK; see the follow-up in PROGRES.md about an official API or open data.

### Dev script

Until the admin screens exist, the team can review from a terminal against the configured development database:

```powershell
cd packages/database
$env:VERIFY_ALLOW_DEV_DATABASE = "1"
pnpm db:verify-company list
pnpm db:verify-company decide <company-slug> VERIFIED
pnpm db:verify-company decide <company-slug> REJECTED "The NUI does not match the business register."
```

It refuses to run without `VERIFY_ALLOW_DEV_DATABASE=1`, with `NODE_ENV=production`, or against a host in `PRODUCTION_DATABASE_HOSTS`. Decisions made with it are audited as `SYSTEM`.

## Discovery and saved candidates (Milestone 12)

Owners, admins and recruiters of a **verified** company can browse candidates who switched on "discoverable" and whose visibility reaches verified companies (verified companies, all companies or public). Other roles get 403; an unverified company gets `COMPANY_UNVERIFIED`.

- **What the company sees** is exactly what `getCandidateView` shows verified companies. A list item is a summary of it (name, headline, location if shown, availability, self-reported skills, verified skills if shown), never contact details; one candidate's page is the full view.
- **Filters** read only what the candidate shows: `skillIds` (up to 10, all must match; a verified skill counts only if verified skills are shown), `verifiedOnly`, `city` and `countryCode` (only candidates who show their location), `workModes`, `employmentTypes` and `availabilityStatuses` (any of the listed values). Lists are comma-separated in the query.
- **Ranking:** with `jobId` (one of the company's own jobs that is not closed; otherwise 404), each candidate gets a live fit from the company's view alone (`companyViewFit`, the same as the application snapshot), and the list is ordered by fit, then most recently updated profile, then ID. A hidden location or hidden verified skills count exactly as if never entered. Without `jobId`, the list is ordered by most recently updated profile and has no fit. Fit is advisory: nobody is hidden below a cutoff.
- **Known limit:** one search ranks at most **1,000** matching candidates (the most recently updated). When more match, the response says `truncated: true`, and narrower filters find the rest. Enough for the first market; a fit index would replace it.
- **Rate limit (confirmed 2026-12-03):** at most **60 discovery reads per company per minute** (the list, one candidate and the saved list together), in the existing `rate_limit_buckets` table, keyed by company. Over it: `RATE_LIMITED` (429). One company reaching it never affects another. Saving and unsaving are not counted.
- **Saved candidates** are private to the company. Saving twice is harmless; saving someone the company cannot discover is 404. Save and unsave are audited (`saved_candidate.saved`, `saved_candidate.removed`; IDs only). The saved list shows only candidates who are still discoverable.
- **The candidate is never told** they were viewed or saved: no notification, and no candidate-facing endpoint shows either.
- **Never the company's own members** (slice 7). A user with an active or suspended membership in the company, whatever their role, is not a candidate for it: they don't appear in its discovery or saved list, their page and saving them are 404 (the same answer as an unknown profile), and the company can't invite them. Someone saved before joining drops out of the saved list but is not deleted, so they return if they leave. A removed member appears again, and every other verified company sees members like anyone else.

## Development note

After `prisma generate` or a new migration, restart the API and web dev servers. A running `next dev` keeps the Prisma client it loaded at startup, so new fields fail with `PrismaClientValidationError: Unknown field` until the restart, even though the database and code are up to date.

## Endpoints

All under `/api/v1`, all signed in.

| Method and path | Who |
|---|---|
| `POST /companies` | any user with a verified email |
| `GET /me/companies` | the user's active memberships |
| `GET` / `PUT /companies/:id` | members read; owners and admins edit |
| `GET /companies/:id/members` | members |
| `PUT` / `DELETE /companies/:id/members/:memberId` | owners and admins |
| `DELETE /companies/:id/members/me` | the member leaving (any role) |
| `GET` / `POST /companies/:id/invitations` | owners and admins |
| `DELETE /companies/:id/invitations/:invitationId` | owners and admins |
| `POST /invitations/accept` (token in the body) | the invited user |
| `GET /me/invitations`, `POST /me/invitations/:id/accept` | the invited user |
| `GET /companies/:id/verification` | members (no contact email) |
| `POST /companies/:id/verification` | owners |
| `GET /admin/verification-requests` | platform administrators |
| `POST /admin/companies/:id/verification` | platform administrators |
| `GET /companies/:id/discovery` (filters, `jobId`, `page`, `pageSize`) | owners, admins and recruiters of a verified company |
| `GET /companies/:id/discovery/:profileId` (`jobId`) | owners, admins and recruiters of a verified company |
| `GET /companies/:id/saved-candidates` (`jobId`) | owners, admins and recruiters of a verified company |
| `PUT` / `DELETE /companies/:id/saved-candidates/:profileId` | owners, admins and recruiters of a verified company |
