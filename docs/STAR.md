# Work log (STAR)

## 2026-12-30: Company Events with computed celebrations and editable tags

- **Situation:** the HRMS had no way to show upcoming birthdays and work anniversaries, no company announcement feed, and the mobile and web home screens could not show the reporting manager in Team or the live office/remote mode before a punch.
- **Task:** add an Events feature (birthdays, anniversaries, permission-gated tagged announcements, editable/deletable/addable tags, reminder notifications) across server, web and mobile, move Team directly below the punch card including the manager, and show the live work mode; keep the contract in step and do not touch production data.
- **Action:** added `EventTag`, `Announcement` and `Organization.eventTagsSeeded` with a migration (RLS enabled), pure event computation with Feb 29 clamping, tag seeding and in-use protection, `events.post` permission, activity logging, `EVENT_REMINDER` daily digest, the `/events` web page and API routes, mobile Events tab and navigation changes, live geofence hook and green Office chips, plus OpenAPI schemas/paths, docs and unit tests.
- **Result:** both apps pass typecheck and lint with 0 errors; `peoplehub` tests pass (219 passed, 148 DB-gated skipped; 41 files passed, 9 skipped) including 4 new event tests; spec lint reports no issues. The migration is not applied and neither the web page nor the mobile screen was clicked through or run on a device.

## 2026-12-28: Logo redesign and opening animation

- **Situation:** The logo's antennae and side figures made it look like an insect, and the app opened with no brand moment.
- **Task:** Design a mark that shows people together and stays readable at favicon size, and animate it on open without a flash of the page or a replay on every refresh.
- **Action:** Tested concepts as SVGs at 16 to 36 px on light and dark. Dropped a lowercase "h", a "P" and a three-colour circle after feedback (J, too plain, Slack). Settled on one ribbon forming three people, in a single flat blue. Rendered the splash on the server with CSS only (`stroke-dashoffset`), and gated it with an inline script that reads `sessionStorage` before first paint.
- **Result:** All logo files and icons replaced. In headless Chrome on `/sign-in`, light and dark, the animation plays on first open, not on reload or with reduced motion, with no console errors. Not checked on signed-in pages, not deployed, and the mobile app still has the old art.

## 2026-12-28: Correction requests that never reached the reporting manager

- **Situation:** An attendance correction was approved by an admin, and the reporting manager had never seen it. Selecting a reporting manager and giving them approval rights were separate settings, and a missing right sent requests to HR with no warning.
- **Task:** Make the selected reporting manager enough for approvals, without overwriting custom roles, exposing requests to skip-level managers or touching the production database.
- **Action:** Traced submit, routing, list and notification code. Derived the team permissions from active direct reports inside `effectivePermissions()` instead of storing a role, and reduced `resolveApprover()` to "active and has a login". Also made the Regularizations tab open on the team list for approvers. Compared failing tests with an unmodified copy of the commit.
- **Result:** Tests on a throwaway Postgres confirm a Member with a report receives and can decide the request, and loses the rights with their last active report. 353 tests pass; the 4 failures also occur without the change. The original request's exact routing was not confirmed, and the change is not deployed.

## 2026-12-28: Push delivery and app version API for the mobile app

- **Situation:** `notify()` reached people in the app and by email only, and the mobile app couldn't learn that a new version existed.
- **Task:** push to phones without slowing requests, without pushing to signed-out phones, and publish the version with no manual step per release.
- **Action:** added `PushDevice` with a cascading foreign key to the Better Auth `Session`, a sender that runs after the response and drops dead tokens from tickets and receipts, and `GET /api/mobile/version`, which reads a release asset instead of GitHub's rate-limited API and caps the minimum version at the published one.
- **Result:** the new tests pass; the 4 failures in the full suite also occur on the unmodified commit. Against a local server, registering stored the phone and signing out removed it. The migration is not applied to production, and delivery through Firebase is not tested.

## 2026-12-24: Activity log for organization admins

- **Situation:** Nothing recorded who changed an employee, role, balance or setting, so an admin could not answer "who did this?". Changes arrive through API routes, scheduled jobs, AI assistants (MCP), the platform console and Better Auth's own endpoints.
- **Task:** Record every organization-level action and give admins a searchable view, without storing sensitive values, failing the action when logging fails, or touching the production database that `.env` points at.
- **Action:** Added an append-only `ActivityLog` table and explicit post-save logging in each route, with field diffs for edits; used Better Auth hooks for sign-ins and membership; split the writer into its own module to avoid an import cycle with `auth.ts`; added a keyset-paginated admin API and page. Wrote a test that scans every route file and fails when a mutating handler neither logs nor is exempt. Real-endpoint tests showed Better Auth refuses `remove-member` even to owners here, so the hook planned for it was dropped.
- **Result:** 344 tests pass on a throwaway Postgres; the 2 failures also occur on the unmodified commit. Type check, lint, build and spec lint pass. The page was checked in headless Chrome on desktop and mobile widths. The migration is not yet applied to production.

## 2026-12-24: Removed repeated auth and settings queries from API route handlers

- **Situation:** Screens fetched several API routes whose handlers depended on tenant-scoped Prisma queries. Each tenant query awaited `activeOrgId()`, which re-ran `getRequestIdentity()` (`auth.api.getSession()` plus `Member` lookup), and Redis-style assumptions about React `cache()` memoising across calls turned out false for Route Handlers in Next.js 16. A temporary probe route calling a `cache()`-wrapped function twice returned `{"a":1,"b":2,"calls":2}`.
- **Task:** Resolve identity, session, role and organization settings once per API request without breaking Server Component caching, batch the attendance team report's per-employee queries, add tenant-scoped Employee indexes, and do not touch the production database.
- **Action:** Added `src/lib/request-memo.ts` using `AsyncLocalStorage` (`withRequestMemo`, `memo` with rejection eviction), wrapped `route()` in it, and applied `memo()` inside `cache()` wrappers for `readIdentity`, `resolve` and timezone/org-settings helpers. Consolidated org settings reads, refactored `getMonth` with shared pure `monthRows()`, added batched `getMonthSummaries()` for `/api/attendance/report`, added three composite `Employee` indexes with migration `20261226030000_employee_tenant_indexes`, and wrote `request-memo.test.ts`.
- **Result:** `npx tsc --noEmit` clean, `npm run lint` 0 errors (5 existing warnings), `npm test` 201 passed / 133 skipped (DB-gated), targeted memo/attendance/timezone run 30 passed / 3 skipped, `npx prisma validate` valid. No production DB access and no live latency measurement.

## 2026-12-23: Replaced Clerk with Better Auth in the web app and API

- **Situation:** Users, organizations, roles, Google tokens and MCP OAuth all lived in Clerk. The web app had to move to Better Auth while the Expo app stayed on Clerk.
- **Task:** Keep Clerk user and organization IDs, keep organization features (except deletion), leave mobile working, and do not test against the production database.
- **Action:** Added the Better Auth server and auth tables sharing `Organization`; replaced Clerk calls with a request-identity resolver and Prisma queries; built the auth, account, consent and member screens; moved Calendar and MCP to Better Auth; wrote an idempotent import script. Ran the built app against a throwaway Postgres with a local mail sink and headless Chrome.
- **Result:** Build, type check and lint pass; 321 tests pass, with 2 failures that also occur without this change; 41 live API checks and 7 browser flows pass. The live run caught and led to fixing an OAuth table seeding error, rejected loopback MCP clients, a refused sign-up shown as success and a signing-key dependency on every page load. Not yet deployed.

## 2026-12-23: Made the Better Auth migration safe for the running release

- **Situation:** A check before deploying showed the migration added `Organization.slug` as `NOT NULL` with no default, while the released code inserts organizations without it. The only configured database was production.
- **Task:** Rehearse backup and migration away from production and keep old-release inserts working.
- **Action:** Added a `gen_random_uuid()` column default; ran Postgres in Podman; applied the old schema and seed, took a `pg_dump`, restored it into a scratch database, then ran `prisma migrate deploy` and an insert/upsert with the old Prisma client.
- **Result:** 1 organization and 30 employees before, in the restored copy and after migrating; the old-client insert and upsert succeeded; 321 tests pass, the same 2 as before fail. Production not touched.

## 2026-12-23: Animated sign-in street and check-in desk

- **Situation:** The signed-out pages had a plain split layout and the check-in card gave no visual cue of being at work.
- **Task:** Centre the sign-in panel, show people walking to work, and show a desk that is empty until check-in, without a new dependency and respecting reduced motion.
- **Action:** Built one SVG walking figure reused by both scenes, animated with CSS keyframes; drove the desk from `today.openSince` in `TodayCard` and `PunchCard`. When the walkers did not move on the running dev server, compared the served stylesheet with a production build.
- **Result:** The build contains all 9 keyframes and the walkers move on a fresh server; the dev server was holding a stale stylesheet. Type check passes. The signed-in dashboard was not visually checked.

## 2026-12-23: Closed an exposure in the auth migrations before production

- **Situation:** While planning the cutover, the new Better Auth and OAuth tables turned out to have no row level security, so Supabase's public API would have exposed them. Not yet applied to production.
- **Task:** Secure them before any production run without rewriting migrations already applied locally.
- **Action:** Added `20261226020000_auth_rls`, enabling RLS with no policies on every public table that lacked it, and applied it to the local database.
- **Result:** 0 public tables without RLS locally; the app, which connects as the table owner, still serves the sign-in page.

## 2026-12-23: Organization deletion and admin assignment in the platform console

- **Situation:** The platform console only managed subscriptions and plans. Operators could not delete an organization, or give one a new admin.
- **Task:** Add both without leaving orphaned tenant data, touching other organizations, or letting an organization lose its last admin.
- **Action:** Tenant tables have no foreign key to `Organization`, so deletion removes each table explicitly in one transaction, with a test that compares the list to `schema.prisma`; the operator must retype the name, checked on the server. Admin assignment promotes, adds or invites depending on the account. Extracted the shared invitation code. Tested against a local Postgres with storage and mail mocked.
- **Result:** After a delete, all tables with `organizationId` hold 0 rows for it and the other organization's rows remain. The new tests pass; the full suite has only the 2 failures that existed before.

## 2026-12-28: Phones could not register for push in production

- **Situation:** the first mobile build with Firebase (1.0.9) showed "Couldn't connect this phone" under Phone notifications, right after the Firebase and FCM setup.
- **Task:** find out whether Firebase, the app or the server was at fault, and get a real notification onto a phone.
- **Action:** `adb logcat` showed the app failing on a 500 `ApiError`, after it already had its Expo token, which ruled out Firebase. Vercel runtime errors showed `P2021`: `public.PushDevice` did not exist. The code had been deployed without migration `20261228000000_push_devices`, because the Vercel build runs only `prisma generate && next build`. Confirmed with `prisma migrate status` that it was the only pending migration, then ran `prisma migrate deploy`.
- **Result:** the phone registered on the next app start with no rebuild or redeploy. One test push got an `ok` ticket and an `ok` receipt from Expo and appeared on the phone.

## 2026-12-30: Recovered the failed Events migration in production

- **Situation:** `prisma migrate deploy` stopped with `P3009` on the production Supabase database: `20261230000000_events` was recorded as failed, blocking all later migrations.
- **Task:** find what the failed run had left behind and finish the migration without losing data or duplicating the default tags.
- **Action:** read the error in `_prisma_migrations.logs` (`42703`: `Organization.eventTagsSeeded` did not exist) and compared the live catalog with the migration in a read-only transaction. The tables, indexes, foreign keys and 12 tags were there; the column was missing and RLS was off. The file had already been corrected and made safe to re-run, so ran `migrate resolve --rolled-back` and then `migrate deploy`. Rejected `--applied`, which would have hidden the missing column and RLS.
- **Result:** `migrate status` reports the schema up to date. The column is `true` for all 4 organizations, there are still 12 tags, and RLS is on for both tables. The Events code was not deployed as part of this.

## 2026-12-30: Events page rebuilt as a social-style feed

- **Situation:** the web Events page split birthdays, anniversaries, announcements and tags into separate cards, and the user wanted it to read like a social media feed.
- **Task:** show everything as one stream of posts without changing the API, which the mobile app also uses.
- **Action:** wrote a pure `buildEventFeed()` that merges computed celebrations and stored announcements by day in the viewer's time zone, and holds back older announcements until their months are loaded so new pages don't insert posts higher up. Rebuilt the page around it, with in-place editing and a tag dialog. Left out upcoming celebrations, because future dates would sit above current posts.
- **Result:** 6 new tests pass, 225 in total, with typecheck and lint clean. Checked in headless Chrome with mocked data only, not signed in or deployed. Upcoming birthdays are no longer visible on the web.

## 2026-12-30: Combining leave types made an explicit choice

- **Situation:** one request could already be split across leave types, but the button appeared only when the chosen type's balance was short, so nobody could mix types by choice.
- **Task:** let employees combine types whenever they want, such as work from home and casual leave, without changing the API.
- **Action:** found that only the form's `!preview.covered` check hid it. Showed the button for any organization with two or more types, stopped the preview effect from clearing the split on date changes, and moved the prefill into a pure `initialParts()`.
- **Result:** 6 new tests pass, 231 in total, with typecheck and lint clean. Checked in headless Chrome with mocked data only, not signed in or deployed.

## 2027-01-02: Diagnosing "mobile notifications still not working" (no code changed)

- **Situation:** Phone notifications from the Android app were reported as not working, although a test push had been delivered on 2026-12-28.
- **Task:** Find where the chain breaks (event → `notify()` → `pushNotifications()` → Expo → FCM → phone) without changing production data.
- **Action:** Checked the released 1.0.13 APK for Firebase config and the messaging service; read `push.ts`, `use-push.tsx` and the `notify()` callers; ran read-only queries on `PushDevice`, `Notification` and `Employee`; listed the `Shift reminders` workflow runs.
- **Result:** APK has Firebase; three phones are registered with live sessions and have Expo ticket ids. Found: (1) the `*/5` GitHub Actions schedule ran 70 times between 2026-12-16 and 2027-01-01, hours apart, so the 30-minute reminder window is usually missed and no `SHIFT_*` notification exists since 2026-12-28; (2) `POST /api/events` never calls `notify()`; (3) the second account (organization Peoplehub HQ) has no registered phone, so its notifications can't push. FCM delivery is not verified: Expo receipts had expired and no test push was sent.

## 2027-01-02: One phone, several organizations

- **Situation:** `PushDevice.token` was unique, so a login in several organizations only received pushes from the one last opened. Announcements sent no notification.
- **Task:** Push from all of a person's organizations without showing them another person's notifications, and notify on announcements.
- **Action:** Made the unique key `(token, employeeId)`; `registerPushDevice()` now replaces the phone's rows in one transaction from `Member` + `Employee.clerkUserId`; added `organizationId` to the push payload and an organization switch on tap in `use-push.tsx`; `POST /api/events` calls `notify()`.
- **Result:** Migrations apply to an empty local Postgres and 18/18 notification tests pass, including a two-organization case. Not yet applied to production or checked on a phone.
