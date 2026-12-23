# Hosting runbook (closed test)

How to put the API and the company dashboard online for the closed test, in your own accounts. Decided 2026-12-22 (see [STATUS.md](STATUS.md#beta-readiness-decisions-2026-12-22)): Vercel Hobby for the API and the web, a new and empty Neon project for production, and Clerk's development instance. Nothing here has been run yet.

## Rules for every step

- **Production connection strings and keys never go into a file in this repo**, not even a gitignored `.env`, and are never pasted into a chat with Claude or into an issue. They live in Vercel's settings, in EAS's environment settings (public `EXPO_PUBLIC_*` values only), and in a password manager.
- For the one-off database commands, put the URL in a **temporary shell variable** in a new terminal window, and close the window afterwards.
- When a command prints a host, check it is the production host before continuing. Our scripts never print a full URL.
- Never run the demo seed (`db:seed:demo`), `db:verify-company` or any test against production. Step 2 makes both scripts refuse it.

## What you need

| Account | Cost | Used for |
|---|---|---|
| Neon (existing) | Free plan | The production database, a separate project |
| Vercel (new or existing, signed in with GitHub) | Hobby, free for non-commercial use | Two projects: `skillprove-api` and `skillprove-web` |
| Clerk (existing account) | Free | A new application, `SkillProve Beta`, using its development instance (step 6) |
| Expo (for the app build later) | Free, 15 Android builds a month | `EXPO_PUBLIC_*` values for the build (step 9) |

## 1. Create the Neon project

1. In the Neon console, **New project**. Name `skillprove-production`. Region **AWS Europe Central 1 (Frankfurt)**, the closest to Kosovo, unless the development project uses another region on purpose. Use the same Postgres major version as the development project (Project settings shows it).
2. Do **not** create it as a branch of the development project: a branch copies its parent's data (demo companies, demo candidates and your test accounts).
3. From **Connect**, copy two connection strings into your password manager: the **pooled** one (host contains `-pooler`) and the **direct** one. Note the direct host (the part after `@` and before the next `/`). It is not a secret, and you need it in steps 2 and 4.

## 2. Apply the migrations and load the skill catalogue

Use a **new PowerShell window** at the repo root, so no `DATABASE_URL` or `DIRECT_URL` is set from an earlier session. Our scripts load the repo's `.env` files, but a variable already set in the shell always wins over them (checked 2026-12-22 with Node 24's `process.loadEnvFile`). That is what keeps these commands on production rather than on the development database.

1. Check the shell is clean. Both lines should print `False`:

   ```powershell
   Test-Path Env:DATABASE_URL
   Test-Path Env:DIRECT_URL
   ```

2. Put the **direct** production URL in a temporary variable without it appearing on screen:

   ```powershell
   # PowerShell 7
   $env:DIRECT_URL = Read-Host "Production direct URL" -MaskInput
   # Windows PowerShell 5.1
   $s = Read-Host "Production direct URL" -AsSecureString
   $env:DIRECT_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)); Remove-Variable s
   ```

3. Check the target before writing anything:

   ```powershell
   pnpm db:migrate:status
   ```

   It must name the **production host** from step 1 and report **16 migrations not yet applied** (the folders in `packages/database/prisma/migrations`). If it names the development host or says "up to date", stop: the variable did not take effect.
4. Apply them, then check again ("Database schema is up to date"):

   ```powershell
   pnpm db:migrate:deploy
   pnpm db:migrate:status
   ```

5. Load the skill catalogue (reference data only, safe to repeat). It prints `Seeding <host>`. That must be the production host.

   ```powershell
   pnpm db:seed
   ```

6. Clear the variable and close the window:

   ```powershell
   Remove-Item Env:DIRECT_URL
   exit
   ```

7. So the demo seed and `db:verify-company` always refuse production, add the production **host only** (not the URL) to your local, gitignored `packages/database/.env`:

   ```
   PRODUCTION_DATABASE_HOSTS=<direct host from step 1>
   ```

## 3. Generate `RATE_LIMIT_HASH_KEY` yourself

A long random secret that keys the hashed client addresses in the public passport route's rate limits. Without it, that route answers 503 in production. Generate it on your machine and paste it straight into Vercel. It is never shown on screen and never saved in a file:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes) | Set-Clipboard
Remove-Variable bytes
```

Paste it into Vercel in step 5, then copy something else so it leaves the clipboard. If it is ever lost or exposed, generate a new one. The only effect is that rate-limit counters start again.

## 4. Platform assessments (optional)

So real testers have something to take on day one, without creating a company: six platform-owned public assessments (see [database.md](database.md#platform-assessments-production)). In a **new** PowerShell window, after step 2:

```powershell
pnpm db:seed:platform --dry-run          # lists what it would insert; connects to nothing
$env:PLATFORM_SEED_DATABASE_URL = Read-Host "Production direct URL" -MaskInput   # or the 5.1 form from step 2
pnpm db:seed:platform --confirm-host=<direct host from step 1>
Remove-Item Env:PLATFORM_SEED_DATABASE_URL
exit
```

It refuses without `--confirm-host`, when the host does not match, and when the target is a database named in `DATABASE_URL` or `DIRECT_URL` (in the shell or a repo env file). It prints "Done: 6 assessments created, 0 already there." A second run creates nothing.

## 5. The API on Vercel

1. **Add New → Project**, import `1vXgod/skillprove`. Project name `skillprove-api`.
2. **Root Directory:** `apps/api` (keep "Include files outside the root directory" on). Framework preset **Next.js**.
3. **Build Command** (override): `cd ../.. && pnpm exec turbo run build --filter=@skillprove/api`. This also generates the Prisma client first. Leave Install Command and Output Directory as detected.
4. **Settings → Build and Deployment → Node.js Version:** 24.x (as `.nvmrc`).
5. **Settings → Functions:** Fluid compute **on** (the default for new projects). Function region the **same as Neon** (Frankfurt, `fra1`, for `eu-central-1`).
6. **Environment variables**, scope **Production**. Mark every secret as Sensitive:

   | Name | Value | Notes |
   |---|---|---|
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1` | Uses the pnpm version pinned in `package.json` |
   | `DATABASE_URL` | Neon **pooled** URL | Secret. The API uses only this one |
   | `CORS_ALLOWED_ORIGINS` | The web's production address from step 7, such as `https://skillprove-web.vercel.app` | Exact origin, no trailing slash, no wildcard. Leave empty for the first deploy |
   | `CLERK_SECRET_KEY` | From Clerk (step 6) | Secret |
   | `CLERK_PUBLISHABLE_KEY` | From Clerk | Public |
   | `CLERK_WEBHOOK_SIGNING_SECRET` | From the webhook endpoint (step 6) | Secret. Add after step 6, then redeploy |
   | `RATE_LIMIT_HASH_KEY` | From step 3 | Secret |
   | `WRITTEN_ANSWERS_TAKEABLE` | `false` | Written questions stay off until Milestone 13 slices 4 and 5 |

   **Not set, on purpose:**
   - `GEMINI_API_KEY` (decision 8). AI generation answers 503 "unavailable" and companies write assessments by hand.
   - `DIRECT_URL` (only migrations need it).
   - `CLERK_JWT_KEY` (optional).
   - `GEMINI_*` and `GENERATION_*` tuning (defaults).
   - Every test and demo variable: `TEST_*`, `DEMO_*`, `VERIFY_ALLOW_DEV_DATABASE`, `PRODUCTION_DATABASE_HOSTS`, `PLATFORM_SEED_DATABASE_URL`.

   Vercel sets `NODE_ENV=production` itself.
7. **Deploy.** Environment variable changes apply only to the next deployment, so redeploy after each change.
8. **Check it.** Use the project's production domain (Settings → Domains, such as `skillprove-api.vercel.app`), not a per-deployment URL:
   - `https://<api>/api/v1/health` → `{"success":true,"data":{"status":"ok",...}}` (the process is up; no database).
   - `https://<api>/api/v1/health/ready` → `{"success":true,"data":{"status":"ready","database":"connected"}}`. A 503 means `DATABASE_URL` is missing or wrong, or Neon is unreachable.
   - `https://<api>/api/v1/me` → 401 (private routes need a session).
9. **Hosted health check (optional):** a free uptime monitor (UptimeRobot, Better Stack or similar) on `/api/v1/health` every 5 minutes. Point it at liveness, not `/health/ready`, so it neither wakes the Neon compute all day nor counts a database blip as the API being down (decision 6).

## 6. Clerk (development instance)

**A separate Clerk application for the closed test** (decided 2026-12-22). In the Clerk dashboard, **Create application**, named `SkillProve Beta`. Do not reuse the application that local development uses. If both shared it, they would share every account, and the single webhook endpoint below sends events only to production. A test account you create or delete while developing would then appear in, or be anonymized in, the production database, and testers could sign in to your local setup. The new application's development instance is still a development instance (decision 4). Its keys go only into Vercel and EAS, never into a local `.env`.

1. In `SkillProve Beta`'s **development** instance:
   - **Native applications:** enable the Native API and add the Android package `com.skillprove.app` (needed before the first build).
   - **Sign-in options:** match the development application (email with a verification code; Google if wanted, using Clerk's shared development credentials).
   - **API keys:** copy the secret key and the publishable key into Vercel (API: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`; web: step 7).
2. **Webhooks → Add endpoint:**
   - URL `https://<api>/api/v1/webhooks/clerk`.
   - Events `user.created`, `user.updated`, `user.deleted`.
   - Copy the endpoint's **signing secret** into Vercel as `CLERK_WEBHOOK_SIGNING_SECRET`, then redeploy the API.
3. After step 7, sign up once on the hosted web with a new email. In the endpoint's **Message attempts**, the `user.created` delivery should show **200**. A 503 means the signing secret or `DATABASE_URL` is missing. A 400 means the signing secret is wrong.
4. If hosted sign-in on the web refuses to return to the Vercel address, add the web origin in Clerk's allowed redirect settings. Not verified: development instances usually accept any origin.

The hosted pages show a "development mode" badge, and the publishable key starts with `pk_test_`. That is expected with a development instance. A production instance needs a domain you own and its own Google credentials ([authentication.md](authentication.md)); not planned for the closed test.

## 7. The web on Vercel

1. **Add New → Project**, the same repository. Project name `skillprove-web`. **Root Directory** `apps/web`, Next.js.
2. **Build Command:** `cd ../.. && pnpm exec turbo run build --filter=@skillprove/web`. Node.js 24.x. Same function region as the API.
3. **Environment variables** (Production):

   | Name | Value | Notes |
   |---|---|---|
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1` | |
   | `NEXT_PUBLIC_API_URL` | `https://<api>` (the API's production domain, no path, no trailing slash) | Public and **fixed at build time**: redeploy after changing it |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | The same publishable key as the API | Public, fixed at build time |
   | `CLERK_SECRET_KEY` | The same secret key as the API | Secret |

4. Deploy, and note the production domain (such as `https://skillprove-web.vercel.app`).
5. **CORS:** set the API's `CORS_ALLOWED_ORIGINS` to exactly that origin and **redeploy the API**. The API accepts a website's session token only from a listed origin ([guards.ts](../apps/api/src/lib/auth/guards.ts)), so without this every signed-in request from the web gets a 401. Preview deployments have other addresses and stay unlisted, so signing in on a preview fails by design.
6. Check: open the web, sign in, open Profile. It loads with no "could not be reached" message. In the browser's network panel, API calls go to the API domain and return 200.

## 8. Before you invite testers

- Play needs two URLs: `https://<web>/privacy` and `https://<web>/delete-account` (built 2026-12-23). Both name the support address `skillprove-support@widecode.site` (`packages/shared/src/legal.ts`), so someone must read that mailbox and handle deletion requests (below).
- Inviting candidates needs a **verified** company, and production has no platform administrator yet. Granting the first one and verifying a company in production needs a decision (STATUS.md, decisions still open).

## 9. Values the app build needs (EAS, later)

The app reads three public values at build time. Set them in the Expo dashboard (Project → Environment variables) for both the **preview** and **production** environments that `apps/mobile/eas.json` names. They are public, so plain-text visibility is fine:

| Name | Value |
|---|---|
| `EXPO_PUBLIC_API_URL` | `https://<api>` |
| `EXPO_PUBLIC_WEB_URL` | `https://<web>` (share links point at `<web>/passport#token`) |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | The publishable key from step 6 |

Our `.env` files are gitignored, so EAS does not upload them, and local development values cannot leak into a build. `eas init` (adds the Expo project ID to `app.json`) and the first build are separate steps, not started yet.

## Deletion requests by email (beta)

During the beta, `/delete-account`, the privacy page and the app's account screens tell users to email the support address from the address they sign in with. Not tried yet. For each request:

1. Check that the email comes from the address of an account: Clerk dashboard → the instance from step 6 → **Users**, search for it. If it does not match, reply asking them to write from their sign-in address.
2. Open that user and **Delete user**. Clerk sends `user.deleted`, and the API anonymizes them as described below.
3. In the webhook endpoint's **Message attempts**, check that `user.deleted` shows **200**.
4. Reply to confirm the account is deleted (the page promises this).

## Account-deletion check (Clerk)

Decision 6: account deletion goes through Clerk first. When a user deletes their account in Clerk's account portal, Clerk sends `user.deleted`. The API then reads the user from Clerk, gets a 404, and anonymizes them (`anonymizeIdentity`, see [database.md](database.md)). Not yet tried end to end.

**Run this on production before testers arrive.** The email deletion requests above depend on the same path (Clerk → `user.deleted` webhook → `anonymizeIdentity`), and it has never run. Until the portal is switched on, do steps 2 to 6 with **Delete user** in the Clerk dashboard instead of step 4, so the email route is the one checked.

1. **Turn it on:** Clerk dashboard → the instance from step 6 → **User & authentication** (account settings) → allow users to **delete their own accounts**. Clerk's own wording may differ slightly.
2. **Webhook ready:** step 6.2 is done, and `user.deleted` is one of the endpoint's events.
3. **Make a throwaway candidate:** sign up in the app or on the hosted web with a new email. Create a profile, add a skill, take one platform assessment so a verified score exists, and (in the app) make a share link and open it once.
4. **Delete it from the app:** Profile → Settings → Security → **Manage password and sign-in methods** (opens Clerk's account portal) → **Delete account** → confirm. Repeat once from the web (Profile → Account tab, the same link) with a second throwaway account.
5. **Check Clerk:** in the webhook endpoint's Message attempts, `user.deleted` shows **200**. If it shows 5xx, Clerk retries; fix the cause (usually `DATABASE_URL` or the signing secret).
6. **Check the effect without a database query:**
   - Signing in again with that email starts a brand-new account with an empty profile and an empty Skill Passport.
   - A share link made before deletion now shows "This link does not work".
   - A company that had an application or invitation from that candidate no longer lists it.
7. **Record the result** in STATUS.md (date, app and web). Only then answer "users can delete their account" in Play's data safety form and Account deletion section.
8. **Afterwards:** `/delete-account`, the privacy page and the account screens (`account.deleteHint`) still say to email us. Change them to describe the portal, and update `LEGAL_PAGES_UPDATED` in `packages/shared/src/legal.ts`.
