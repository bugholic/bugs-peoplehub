# PeopleHub developer log

One file to understand how PeopleHub got to where it is: **what** was built each day, **why** it was built that way, **which files** it touched, and **which commit** carried it. Read top to bottom for the story; search for a file path, permission key, migration name or commit hash to find when and why it changed.

| Section | Written by | What it holds |
|---|---|---|
| [1. Project map](#1-project-map) | people | Stack, repos, environments, where the main pieces live |
| [2. Decision register](#2-decision-register) | people | Every architectural or product decision, with the reason and the code it lives in |
| [3. Daily journal](#3-daily-journal) | people | One entry per working day, newest first: what changed, decisions, key files, commits, follow-ups |
| [4. Open items](#4-open-items) | people | What is known to be unfinished or pending outside the code |
| [5. Commit ledger](#5-commit-ledger) | `scripts/devlog.mjs` | Every commit, newest first, by day: full message and every file added/modified/deleted |

## How to keep this file current

1. **Every working day you change something, add or extend the day's entry in [§3](#3-daily-journal)** (newest at the top). Use the template below. Name real files, routes, tables/columns, permission keys and migrations, and say what the code did before vs. after.
2. **A decision that later code depends on goes in [§2](#2-decision-register)** as the next `D-NN` row, and the journal entry links to it. Never rewrite an old decision: add a new row that supersedes it and mark the old one `superseded by D-NN`.
3. **The commit ledger ([§5](#5-commit-ledger)) is generated; don't edit it.** `.githooks/pre-commit` runs `scripts/devlog.mjs` and stages the result, so every commit carries the ledger up to its parent. A commit cannot contain its own hash, so your newest commit shows up in the ledger with your next commit (or run `npm run devlog` and commit). Commits that only touch this file are left out of the ledger.
   - The hook is enabled by `npm install` (`"prepare": "node scripts/devlog.mjs --install-hooks"` sets `git config core.hooksPath .githooks`). On an existing clone run `npm run devlog -- --install-hooks` once.
   - If this file has unstaged hand edits when you commit, the hook refreshes the ledger but doesn't stage the file, so it won't sweep half-written notes into an unrelated commit.
   - `node scripts/devlog.mjs --check` exits 1 when the ledger is stale (for CI).
4. **Write commit messages for this log**: a subject that says what changed (not "fixed design"), and a body with *Why:* and *How:*. The ledger quotes the body verbatim, so the history is only as good as the messages.
5. Feature-level detail still lives where it did: [`TODO.md`](./TODO.md) (task list + progress log), [`MOBILE-HANDOFF.md`](./MOBILE-HANDOFF.md) (what the mobile app must mirror), [`MCP.md`](./MCP.md), [`HRMS-GAP-ANALYSIS.md`](./HRMS-GAP-ANALYSIS.md), [`../CHECKPOINT.md`](../CHECKPOINT.md) (the October build). This log links to them rather than copying them.

Journal entry template:

```md
### YYYY-MM-DD: short headline

**Changed**
- What the code did before → what it does now (files, routes, tables, permissions).

**Decisions:** D-NN (new), D-MM (applied).

**Key files:** `src/...`, `prisma/migrations/...`

**Commits:** `abc1234` subject · `def5678` subject

**Verified:** tsc / eslint / which tests / not clicked through / not run against the DB, and why.

**Follow-ups:** anything left pending (env vars, migrations to apply, dashboard settings).
```

---

## 1. Project map

| Area | Detail |
|---|---|
| Product | Multi-tenant HRMS: employee directory and profiles, attendance (geofenced office or remote sessions, shifts, regularization, remote-work approval), leave (types, balances, combined leave, approvals), holidays, events (birthdays, work anniversaries, tagged announcements), notifications (in-app + email + push), roles and permissions, platform plans, MCP server for AI assistants. |
| Web/API repo | This repo, `github.com/bugholic/bugs-peoplehub` (branch `main`), deployed on Vercel (`bugs-peoplehub.vercel.app`). |
| Mobile repo | `github.com/bugholic/bugs-peoplehub-app` (Expo, sibling folder `../mobile`). It follows the web app; what it must mirror is in [`MOBILE-HANDOFF.md`](./MOBILE-HANDOFF.md). |
| Framework | Next.js 16 App Router (`src/app`), React 19, Tailwind 4, shadcn-style components in `src/components`. There is no middleware: each page and route checks auth itself. Read `node_modules/next/dist/docs/` before using Next APIs: this version differs from older docs (see `AGENTS.md`). |
| Data | PostgreSQL on **Supabase** (since 2026-12-16/17; Neon before, kept as a frozen copy). Prisma 7 (`prisma-client` generator → `src/generated/prisma`, `@prisma/adapter-pg`). Run the Prisma CLI from inside `peoplehub/` (local 7.10.x). |
| Auth | Better Auth (`src/lib/auth.ts`: email + password, Google, organizations, OAuth server for MCP) since 2026-12-23. `src/lib/request-auth.ts` resolves the caller (web cookie, or a Clerk bearer token from the mobile app); `src/lib/authz.ts` turns that into the app `Session`. See D-40 to D-44. |
| Tenancy | `src/lib/db.ts`: tenant-scoped Prisma extension adds `organizationId` to every query; `runAsOrganization` / `runAsSession` (AsyncLocalStorage) bind it outside a browser request (cron jobs, MCP). |
| Permissions | `src/lib/permissions.ts` (catalog, presets, defaults), custom access roles (`AccessRole`), enforced in every route with `requireSession` / `requirePermission`. Org admins always hold everything. |
| Plans | `src/lib/plans.ts` (modules + employee cap), `src/lib/subscription.ts`; `route()` in `authz.ts` gates each API path by module. Platform console at `/platform` (`PLATFORM_ADMIN_EMAILS`). |
| Contract | `openapi/peoplehub.yaml` (keep in step with every route change; `postman spec lint openapi/peoplehub.yaml`), Postman collection in `postman/`. |
| Jobs | `/api/cron/daily` (Vercel cron, `vercel.json`): escalation, approval reminders, attendance auto-logout / auto-close / missing attendance, event reminder digest, idempotency pruning. `/api/cron/shift-reminders` and `/api/cron/attendance-logout` every 5 min from GitHub Actions (`.github/workflows/shift-reminders.yml`, `attendance-auto-logout.yml`). All need `CRON_SECRET`. |
| Tests | Vitest (`npm test`). Unit tests run anywhere; DB tests (`describe.skipIf(!process.env.DATABASE_URL)`) create throwaway orgs. **The local `.env` points at the production database**: run DB tests against a separate database. |

---

## 2. Decision register

| # | Date | Decision | Why | Where |
|---|---|---|---|---|
| D-01 | 2026-10-18 | Next.js App Router with plain dynamic rendering; `cacheComponents` / PPR removed. | Every page is behind auth and reads the session, so there was no static shell to prerender and the build failed. | `next.config.ts`, `CHECKPOINT.md` |
| D-02 | 2026-10-18 | Contract-first API: `openapi/peoplehub.yaml` describes every route, the Postman collection is generated from it, spec lint must stay clean. | One reviewable contract for web, mobile and tests. | `openapi/`, `postman/` |
| D-03 | 2026-10-18 | `@db.Date` columns are serialized with `toIsoDate()` (`YYYY-MM-DD`), never as a full ISO datetime. | `parseIsoDate` in the UI is strict; a datetime string crashed the dashboard holidays widget. | `src/lib/dates.ts`, every route returning a date |
| D-04 | 2026-10-19 | Attendance is a day log with several **sessions**; each session is `OFFICE` (inside a location geofence) or `REMOTE`; ending a remote session raises a `RemoteWorkRequest` for HR. | Lets people check in/out several times a day and work remotely, with HR review instead of a hard block. | `src/lib/attendance.ts`, migrations `20261019044304_office_geofence_remote_work`, `20261019060000_attendance_sessions` |
| D-05 | 2026-11-24 | Clerk replaces the hand-rolled JWT (`jose` + `bcryptjs`) auth; users start fresh in Clerk. | Managed auth, social login, organizations, and later OAuth for MCP. | `src/lib/authz.ts`, `src/app/sign-in`, commit `8c22d4a` |
| D-06 | 2026-11-24 | Multi-tenancy through Clerk Organizations: `organizationId` on every tenant table, enforced by a tenant-scoped Prisma client that **fails closed** with no active org; `dbUnscoped` only for seed/maintenance/platform. | Full isolation between companies without trusting each route to filter. | `src/lib/db.ts`, migration `20261124010000_multi_tenant_clerk`, `tenant-scope.test.ts` |
| D-07 | 2026-11-24 | Authorization is per resource (`requireSession` / `requirePermission` in every handler), not path matching in middleware; `proxy.ts` only runs `clerkMiddleware()`. | Clerk deprecated `createRouteMatcher`; path rules can drift from Next routing. | `src/proxy.ts`, commit `01dbd47` |
| D-08 | 2026-11-24 | Employee codes = two-letter org prefix + atomic serial (`AC001`); the prefix is fixed at creation. | Predictable per-org codes that don't change when the org is renamed. | `src/lib/emp-code.ts`, `Organization.empPrefix/empSerial` |
| D-09 | 2026-11-24 | Files (photos, banner) live in object storage behind app routes that check permissions, sniff magic bytes (JPEG/PNG/WebP only) and cap size. | Private bucket, tenant-scoped keys, never trust `Content-Type`. | `src/lib/storage.ts`, `/api/employees/[id]/photo`, `/api/organization/banner` |
| D-10 | 2026-11-26 | Permission model: a catalog of keys enforced by routes; custom access roles layer on top of always-on employee self-service; Clerk org admins always hold every permission. | HRMS-style roles (HR, team lead) without hard-coded role checks, and no way for an org to lock itself out. | `src/lib/permissions.ts`, `src/lib/access-roles.ts`, `/roles` |
| D-11 | 2026-11-26 | Leave balances are provisioned lazily (`ensureBalances`), prorated in the joining year, carry-forward is **computed** from the previous year, and manual changes go through an adjustment ledger. | No cron needed for new people/types/years; late approvals stay correct; every balance change is explained. | `src/lib/leave.ts`, `LeaveBalanceAdjustment` |
| D-12 | 2026-11-26 | Notifications are best-effort (`notify()` never throws) and background jobs bind a tenant with `runAsOrganization`. | A failed notification must never fail the user's write; jobs run without a signed-in request. | `src/lib/notifications.ts`, `src/lib/notification-events.ts`, `src/lib/jobs/` |
| D-13 | 2026-11-26 | Shift, time zone and week-off resolve location override → organization; changes are not retroactive. | Offices in different zones/work weeks; past day counts and metrics stay stable. | `src/lib/shifts.ts`, `src/lib/timezone.ts`, `src/lib/week-off.ts` |
| D-14 | 2026-11-26 | Absence is derived on read, not stored; a daily job only notifies about missing attendance. | No rows to repair when leave, holidays or week-offs change later. | `deriveDayStatus`, `src/lib/jobs/attendance.ts` |
| D-15 | 2026-11-26 | Extended profile in a separate 1:1 `EmployeeProfile` table with section-level view/edit rules; sensitive IDs/bank need `employees.view_sensitive` / `employees.edit_sensitive`. | Keeps `Employee` lean and lets each section have its own audience. | `src/lib/profile-fields.ts`, `/api/employees/[id]/profile` |
| D-16 | 2026-12-13 | **L1 visibility**: without an org-wide permission a person sees only themselves, their reporting manager and their direct reports. Supersedes the open directory. | Privacy expectation for an MVP customer. | `src/lib/visibility.ts` |
| D-17 | 2026-12-13 | Approver = direct manager (if they can approve) else the HR queue; escalation and deactivation go straight to HR. Supersedes the 2026-11-26 walk up the reporting chain. | A skip-level manager must never see a request (consistent with D-16). | `src/lib/approvals.ts` |
| D-18 | 2026-12-13 | Email behind a provider abstraction (SMTP / Resend, no SDK), sent with `after()` so it never delays a response; each org can configure its own sender, secrets AES-256-GCM encrypted with `SECRETS_KEY` and never returned. | No domain yet (Gmail SMTP works now); orgs want mail from their own address. | `src/lib/email/`, `src/lib/secrets.ts`, `EmailSettings` |
| D-19 | 2026-12-13 | Google Calendar on the home screen is opt-in per person (and org-wide switchable from 2026-12-15); the token comes from Clerk only after opt-in. | Calendar scope is sensitive; ask only when someone wants it. | `src/lib/calendar.ts`, `Organization.calendarEnabled` |
| D-20 | 2026-12-13 | The MCP server calls the app's **own route handlers in-process** (`callRoute` under `runAsSession`) instead of reimplementing logic. | Identical validation, permissions, tenant scoping and side effects whichever client acts. | `src/lib/mcp/`, `docs/MCP.md` |
| D-21 | 2026-12-14 | Connecting an AI assistant is itself a permission, `org.mcp`, enforced in `resolveMcpSession`; admins always hold it, no preset includes it. | Admins decide who may act through an assistant. | `src/lib/mcp/session.ts`, `permissions.ts` |
| D-22 | 2026-12-15 | Platform plans: a plan grants modules + an active-employee cap; `route()` gates every API path by module; platform admins are an email allowlist (`PLATFORM_ADMIN_EMAILS`, fails closed). | Sell tiers; the vendor team manages orgs without being org members. | `src/lib/plans.ts`, `src/lib/subscription.ts`, `src/lib/platform-auth.ts`, `/platform` |
| D-23 | 2026-12-15 | Join by company email domain is implemented in the app (`Organization.emailDomain`; membership created on sign-in with a verified address), not with Clerk Verified Domains; free mail providers can't be claimed. | Clerk's feature only sends invites/suggestions and needs instance setup. | `src/lib/domain-join.ts` |
| D-24 | 2026-12-15 | Banner uploads capped at 4 MB and resized/re-encoded in the browser. | Vercel rejects function bodies over 4.5 MB before the route runs. | `src/lib/upload-limits.ts`, commit `6f847e8` |
| D-25 | 2026-12-16 | Shift reminders run every 5 minutes from GitHub Actions calling `/api/cron/shift-reminders`; they are once-per-boundary via the notification `link`. | Vercel Hobby only allows daily crons. | `.github/workflows/shift-reminders.yml`, `src/lib/jobs/shift-reminders.ts` |
| D-26 | 2026-12-16 | Move the database and storage from Neon to **Supabase**; Neon stays as a frozen copy. RLS is enabled with **no policies** on every public table; **every migration that creates a table must enable RLS**. | Supabase exposes `public` through PostgREST with the anon key; the app only uses Prisma (owner role bypasses RLS). | `scripts/migrate-db-from-neon.ts`, migration `20261216010000_enable_rls` |
| D-27 | 2026-12-17 | Offline punches carry a client id (unique per session side, replay-safe) and an optional `occurredAt` clamped to ≤5 min in the future and ≤48 h old, ordered against the day's sessions. | Mobile can queue punches offline without duplicates or time travel. | `src/lib/attendance.ts`, migration `20261217000000_punch_client_ids` |
| D-28 | 2026-12-20 | A day's work mode is the latest session's `OFFICE`/`REMOTE`; `HYBRID` is no longer stored or shown; check-out reports where it was recorded. | "Office + remote" confused people; a mismatch is now warned about instead. | `combineWorkMode`, `effectiveDayMode` in `src/lib/attendance.ts` |
| D-29 | 2026-12-21 | `Idempotency-Key` header on every non-GET via `route()`; stored 2xx responses are replayed. | The offline-first mobile outbox retries writes. | `src/lib/idempotency.ts`, `IdempotentRequest` |
| D-30 | 2026-12-21 | Company year cycle: a leave/holiday `year` is the **cycle year** (the year the cycle starts in), so balance and adjustment keys don't change; changing the start month re-keys balances in one transaction and logs `CYCLE_CHANGE`. | Orgs run April–March (or other) leave years. | `src/lib/year-cycle.ts`, `rebalanceForCycleChange` |
| D-31 | 2026-12-21 | _Superseded by D-35._ MCP employee self-service punches send **no location and no timestamp** (server time). A `check_in` is therefore a `REMOTE` session reviewed by HR; `check_out` keeps the mode set at check-in, so an office session started in the app stays `OFFICE`. | A model could invent coordinates and defeat the geofence, or backdate a punch. | `src/lib/mcp/tools.ts` (`check_in`, `check_out`) |
| D-32 | 2026-12-21 | Changing an employee's `status` through `PATCH /api/employees/[id]` needs `employees.deactivate` (like `DELETE`), and reactivation checks the plan's employee cap. | `employees.edit` alone could offboard people, and reactivation bypassed the seat limit. | `src/app/api/employees/[id]/route.ts` |
| D-33 | 2026-12-21 | This file is the single developer log; its commit ledger is generated by a pre-commit hook. | One place for the why behind the code, with history that can't drift from git. | `docs/DEVLOG.md`, `scripts/devlog.mjs`, `.githooks/pre-commit` |
| D-34 | 2026-12-21 | The built-in MANAGER / EMPLOYEE roles' permissions are editable per organization (`Organization.roleDefaults` JSON; a missing key = the factory default in `permissions.ts`); ADMIN stays fixed at every permission. Precedence: ADMIN → custom access role → org's built-in default → factory default. | Admins expected to edit the three roles they see, and assigning a custom role to every manager was the only way to change their access (and new managers missed it). ADMIN stays fixed so an org can't lock itself out (D-10). | `src/lib/permissions.ts` (`effectivePermissions`, `parseRoleDefaults`), `src/lib/access-roles.ts`, `PUT /api/roles/defaults` |
| D-35 | 2026-12-21 | **No check-in/check-out through MCP**; assistant self-service is leave only (balances, preview, apply, list, withdraw). Supersedes D-31. | An assistant can't supply a verified device location (the model has no GPS; claude.ai reaches `/api/mcp` from Anthropic's servers), so an assistant punch is either unverifiable remote time or spoofable office time. If wanted later: a hand-off link to a page that reads the device location and calls the normal punch routes. | `src/lib/mcp/tools.ts`, `src/lib/mcp/server.ts`, `mcp-route.test.ts` |
| D-36 | 2026-12-21 | Company policies are tenant-owned `Policy` rows (`title` + an uploaded PDF stored in the private object bucket at `orgs/{orgId}/policies/{policyId}.pdf`, sniffed as `%PDF-`, max 4 MB like the banner), shown in a Policies card on the dashboard home only, readable/downloadable by every member via `/api/policies/[id]/pdf`; uploading, updating (title and/or replacement PDF) and removing need the new `policies.manage` permission (Clerk org admins hold it automatically, HR preset does not). | One obvious place for the whole company to read policies as official PDFs, with publishing kept with admins and assignable to custom roles like every other permission (D-10). | `prisma/schema.prisma`, `prisma/migrations/20261224010000_policy_pdfs`, `src/lib/policies.ts`, `src/app/api/policies`, `src/lib/permissions.ts`, `src/app/(app)/dashboard/policies-card.tsx` |
| D-37 | 2026-12-21 | The **check-out location alone** decides a session's final mode: `checkOut()` runs `matchOfficeAt(location)` and `resolveEndedSessionMode(!!office)` returns `OFFICE` inside an office geofence, `REMOTE` outside all of them (or with no location). Only a `REMOTE` ended mode raises/adds to the day's `RemoteWorkRequest` for HR. A remote check-in checked out inside an office becomes `OFFICE` with no remote request. Partly supersedes the check-in-only mode rule in D-04. | HR should review time punched out away from the office even when the person had checked in at an office geofence; an office check-out is just an office check-out. | `src/lib/attendance.ts` (`checkOut`, `resolveEndedSessionMode`), `src/lib/__tests__/attendance.test.ts`, `prisma/schema.prisma` |
| D-38 | 2026-12-22 | Sessions still open 6 hours after their shift's scheduled end are force-logged-out at **shift end + 6h**, recorded from the **check-in location only**: the session keeps its check-in mode/office and copies its check-in coordinates, so no remote-work request is raised; the log gets `AttendanceLog.autoLogout` (with `autoClosed`) and an `ATTENDANCE_AUTO_LOGGED_OUT` notification. Runs every 5 minutes via `/api/cron/attendance-logout` (`.github/workflows/attendance-auto-logout.yml`, same pattern as D-25) and in the daily job; people without a shift stay on the existing 16h auto-close. A later approved regularization or admin edit clears `autoLogout`. | People forget to check out; after a 6h grace the system closes the day, and since no trustworthy location exists at that time the check-in location is the only defensible one. | `src/lib/jobs/attendance.ts` (`autoLogoutAfterShift`), `src/app/api/cron/attendance-logout`, `.github/workflows/attendance-auto-logout.yml`, `prisma/migrations/20261225000000_attendance_auto_logout` |
| D-39 | 2026-12-22 | Organizations choose which notification types send emails via an **opt-out list** `Organization.emailDisabledTypes String[] @default([])` (empty = all on), edited on Settings → Emails sent (`GET`/`PUT /api/organization/email/types`, `org.email`). `notify()` always creates the in-app notification; only `emailNotification()` checks the list. Wording lives in `src/lib/notification-catalog.ts` (one entry per `NOTIFICATION_TYPES` value, with group/label/description). Test emails ignore the list. | Admin asked to see every action that sends email and turn off the ones they don't want; an opt-out list keeps existing organizations and tests unchanged (all on by default), and keeping in-app notifications avoids silently losing records. | `src/lib/notification-catalog.ts`, `src/lib/notifications.ts`, `src/lib/email/settings.ts`, `src/app/api/organization/email/types/route.ts`, `src/app/(app)/settings/email-events-setting.tsx`, `prisma/migrations/20261225010000_org_email_types` |
| D-40 | 2026-12-23 | Auth moves from Clerk to **Better Auth** for web and API; Clerk user and organization IDs are kept and the `Organization` table is shared with the organization plugin. Supersedes the Clerk parts of D-10 and D-36 (roles now come from `Member.role`). | Own the identity data and drop the hosted dependency; keeping IDs means no `Employee` or tenant rows change. | `src/lib/auth.ts`, `prisma/migrations/20261226000000_better_auth`, `scripts/import-clerk.ts` |
| D-41 | 2026-12-23 | The mobile app stays on Clerk for now: `/api` accepts its Clerk bearer token, but membership and role come from our `Member` table once the user is imported. New users and organizations are off unless `AUTH_ALLOW_NEW_USERS` / `AUTH_ALLOW_ORG_CREATION` are `true` (invitations always work). | Web ships without waiting for mobile; a user or organization that exists only here can't use the mobile app. | `src/lib/request-auth.ts`, `src/lib/auth.ts` |
| D-42 | 2026-12-23 | Membership, role and invitation writes go through the app's own routes (PeopleHub permissions), writing Better Auth's tables directly. The Better Auth `manager` and `member` roles have no organization rights. | `/api/auth/organization/*` is public; rights there would let someone skip app permission, plan-limit and domain checks. | `src/lib/members.ts`, `src/app/api/organization/*` |
| D-43 | 2026-12-23 | Optional `string[]` fields of the OAuth provider are `Json?` columns, written through `authDb`. | The provider treats `null` (unrestricted) differently from `[]`, which a Prisma list can't hold. | `src/lib/auth-db.ts`, `prisma/migrations/20261226010000_oauth_provider` |
| D-44 | 2026-12-23 | `jwt({ disableSettingJwtHeader: true })`: sessions never sign a JWT; only OAuth tokens do. | Otherwise every `getSession()` reads and decrypts the signing key, and a changed secret breaks every page. | `src/lib/auth.ts` |

| D-45 | 2026-12-23 | `Organization.slug` has a database default (`gen_random_uuid()::text`). | The release running during a migration doesn't send `slug`; without a default its organization inserts fail until the new release is deployed. | `prisma/schema.prisma`, `prisma/migrations/20261226000000_better_auth` |
| D-46 | 2026-12-22 | Replace the mixed `/settings` ("Structure & branding") and `/organization-management` admin pages with two focused pages: `/configure-peoplehub` ("Configure PeopleHub") for app-level settings (Google Calendar, email notifications, email events, AI assistant/MCP) and `/organization-management` ("Organization management") for organization settings (org details, banner, time zone, weekly off, year cycle, departments, designations). Both are gated by plan module `settings`; `/organization-management` needs `org.structure` (HR keeps access) and shows the admin-only org profile form only to ADMIN. `/settings` redirects to `/configure-peoplehub`. | The two pages overlapped and mixed organization settings with PeopleHub app configuration; the plan module and `org.structure` labels still said "Structure & branding". | `src/app/(app)/configure-peoplehub/`, `src/app/(app)/organization-management/`, `src/components/nav-sidebar.tsx`, `src/lib/plans.ts`, `src/lib/permissions.ts`, `next.config.ts` |
| D-47 | 2026-12-23 | Platform admins delete an organization permanently: every tenant table in one transaction, then its storage prefix, after the operator retypes its name. User accounts stay. Better Auth's own `disableOrganizationDeletion` stays on. | Deactivating a subscription already covers reversible blocking. Tenant tables have no foreign key to `Organization`, so Better Auth's delete would leave their rows behind; a test compares the list with `schema.prisma`. | `src/lib/platform-organizations.ts`, `src/lib/storage.ts` |
| D-48 | 2026-12-23 | A platform admin assigns organization admins by email: members are promoted, verified accounts are added directly (no company-domain check), others are invited. Owners and the last admin can't be removed. | An organization whose admin left could not recover by itself. An unverified account doesn't prove who owns the address. | `src/lib/platform-organizations.ts`, `src/lib/invitations.ts` |
| D-49 | 2026-12-23 | Active plans and organizations with an active subscription cannot be deleted from the platform console; deactivate them first. | An active plan/tenant is still in service; deleting it skips the reversible deactivate step and destroys a working configuration. | `src/app/api/platform/plans/[id]/route.ts`, `src/lib/platform-organizations.ts`, `src/app/platform/platform-console.tsx` |
| D-50 | 2026-12-23 | App shell gets a frosted-glass blue backdrop: fixed sky-blue gradient in light theme and royal-blue gradient in dark theme, drawn on `body`; `--background`, `--card`, `--sidebar`, `--popover` (and secondary/muted/accent) become translucent tints and shell/card/overlay surfaces get `backdrop-filter: blur(22px)`. | Requested frosted-glass blue background for both themes while keeping the existing token-driven components; blur is applied centrally via `data-slot` selectors so shadcn primitives need no per-component edits. | `src/app/globals.css` (`:root`, `.dark`, `body`, `.dark body`, `data-slot` blur rule) |
| D-51 | 2026-12-23 | Dark theme backdrop changed from royal blue to **navy blue** with a denser white frost (a white-alpha linear-gradient layer over the navy gradients, and lighter/whiter translucent dark tokens). Supersedes the dark half of D-50. | User asked for navy blue with higher white frosted-glass density in the dark UI. | `src/app/globals.css` (`.dark`, `.dark body`) |
| D-52 | 2026-12-23 | Primary button/accent colour moved from indigo (hue 277) to the backdrop's blue: `--primary` and `--sidebar-primary` sky-blue in light (`oklch(0.56 0.17 235)`), brighter blue in dark (`oklch(0.62 0.16 245)`); `--ring`, `--sidebar-ring`, `--chart-1` aligned to the same hue. | User asked for the primary button colour to match the background. | `src/app/globals.css` (`:root`, `.dark`) |
| D-53 | 2026-12-23 | _(superseded by D-64)_ Post-login loading shows a full-screen `DeskSetupScreen` (person walks in, monitor/keyboard/plant appear, screen lights up) instead of the app structure/spinner: root `loading.tsx` is the Suspense fallback for server loads and returns `null` on auth routes; the dashboard's client data-load returns the overlay variant, which covers the already-mounted shell. | User asked not to show structure while login data loads and not to show the loader on the login screen; the root fallback keeps the shell unrendered during server wait, the dashboard overlay covers it during client fetch. | `src/components/office-scene.tsx`, `src/app/loading.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/globals.css` |
| D-54 | 2026-12-23 | _(superseded by D-64)_ **No skeleton placeholders**: `Spinner` (in `src/components/ui.tsx`) is now an animated loader — dual counter-spinning rings, pulsing centre dot and three bouncing dots — still exported under the same name for every existing call site. Leave balance skeleton tiles in `(app)/leave/page.tsx` → `<Spinner />`; removed the last `Skeleton` import from `ui.tsx`. | User asked to replace all skeleton loading with animated loaders; keeping the `Spinner` export avoids touching ~26 call sites. | `src/components/ui.tsx`, `src/app/(app)/leave/page.tsx` |

| D-55 | 2026-12-24 | API request helpers are memoised through an `AsyncLocalStorage` map (`src/lib/request-memo.ts`: `withRequestMemo()`, `memo()`), and `route()` wraps every handler in `withRequestMemo()`. `readIdentity`, `resolve` and timezone/org settings helpers remain wrapped in React `cache()`, which covers Server Components; outside a React render `memo()` is the actual single-call cache. | React `cache()` does not memoise inside Next 16 Route Handlers: a probe calling a cached function twice returned two calls because no React dispatcher is active. Without ALS each tenant query's `activeOrgId()` re-ran `getRequestIdentity()` (`auth.api.getSession()` + `Member` lookup), and each route re-resolved the session, multiplying DB round trips per page load. | `src/lib/request-memo.ts`, `src/lib/authz.ts` (`route`, `resolve`), `src/lib/request-auth.ts`, `src/lib/timezone.ts`, `src/lib/access-roles.ts` |
| D-56 | 2026-12-24 | Added Employee composite indexes `(organizationId, status)`, `(organizationId, departmentId, status)` and `(organizationId, reportingManagerId, status)` (`prisma/migrations/20261226030000_employee_tenant_indexes`). | Directory, lookups, department presence and direct-report queries filter on these tenant-scoped columns; the only prior Employee index was `organizationId`. | `prisma/schema.prisma`, `prisma/migrations/20261226030000_employee_tenant_indexes/migration.sql` |
| D-57 | 2026-12-24 | **Activity log is written explicitly by each route, after the change is saved, best effort** (`logActivity` / `logChanges`; a failure goes to `console.error`). Rows have no foreign keys and carry copied names. A test fails when a mutating route neither records nor is listed as exempt. | A Prisma extension or database trigger would catch everything but only sees rows, not intent ("approved leave" vs. three table writes), nor the actor in jobs. Writing inside each transaction would make a log failure block the action. Tradeoff: a crash between the two writes loses that entry. | `src/lib/activity.ts`, `src/lib/activity-record.ts`, `src/lib/__tests__/activity-coverage.test.ts` |
| D-58 | 2026-12-24 | The log is for organization admins only (not a grantable permission), on every plan, and never pruned. It never holds secrets, personal / identity / bank values (field names only), leave reasons, decision notes or punch coordinates; the platform operator appears as "Platform administrator". | It shows what everyone did, including HR, so a custom role shouldn't open it. Admins can already see the underlying records; the log shouldn't be a second copy of sensitive data that outlives them. | `src/app/api/activity/route.ts`, `src/lib/activity.ts` |
| D-59 | 2026-12-28 | **Push goes through Expo's push service from `notify()`**, and a `PushDevice` belongs to the Better Auth `Session` with a cascading foreign key. | Same single entry point as email. Tying the phone to the session means sign-out, "sign out other sessions" and password resets stop the pushes with no extra code. Receipts are read before the phone's next push instead of by a job, because Vercel Hobby cron is daily. Tradeoff: text passes through Expo and Google. | `src/lib/push.ts`, `src/lib/notifications.ts`, `prisma/migrations/20261228000000_push_devices` |
| D-60 | 2026-12-28 | The Android version comes from a `version.json` release asset, not the GitHub API or an env var. `MOBILE_MIN_VERSION` is capped at the published version. | Assets aren't rate limited and are written by the build itself, so a release needs no server change. The cap prevents locking everyone out with nothing to install. | `src/lib/mobile-release.ts`, `src/app/api/mobile/version/route.ts` |
| D-61 | 2026-12-28 | **Being a reporting manager grants approve rights.** Anyone with an active direct report gets `leave.approve_team`, `attendance.approve_team` and `attendance.report_team` on top of their role. Derived per request, never stored. Amends D-17: the HR queue is used only when the manager is missing, inactive or has no login. | A Member picked as reporting manager could not approve, and requests went to HR without telling anyone. Assigning the Manager role on selection was rejected: it could overwrite a custom role and would go stale when the reporting line changes. Cost: a reporting manager can no longer be denied approval by role, and one more `count` per non-admin request. | `src/lib/permissions.ts`, `src/lib/authz.ts`, `src/lib/access-roles.ts`, `src/lib/approvals.ts` |
| D-62 | 2026-12-28 | **The logo is one unbroken ribbon forming three people arm in arm**, in one flat blue: `#0080cc` (matches `--primary`) on light, `#3da9f5` on dark. SVG is the master format. | The old symmetric mark (antennae, side figures) looked like an insect, and the user wants the mark to show togetherness, not a letter. Rejected: a lowercase "h" with a dot (read as a J), a "P" with a person in its bowl (too plain) a three-colour circle of people (looked like Slack) and a violet-to-blue gradient (user wants monochrome). | `public/brand/*.svg`, `src/components/nav-sidebar.tsx` (`Logo`) |
| D-63 | 2026-12-28 | **The opening animation is server-rendered CSS in the root layout, shown once per tab session.** An inline script sets `data-splash` on `<html>` before first paint, using `sessionStorage`. | A client component would start only after hydration, flashing the page first. Playing on every load would add about 2.4 s to each refresh. Cost: the page is covered for that time on first open even if it is ready sooner, and the ribbon path is duplicated from `mark-light.svg`. The desk loader (D-53) still shows if data takes longer. | `src/components/logo-splash.tsx`, `src/components/inline-script.tsx`, `src/app/layout.tsx`, `src/app/globals.css` |
| D-64 | 2026-12-28 | **Every loader in the web app is the PeopleHub logo**, drawing and undrawing on a loop. The opening splash, `Spinner`, the full-screen loader and loading toasts share `AnimatedLogoMark`. Supersedes D-53 (desk loader visual; where it shows is unchanged) and D-54 (ring/dot spinner). | User found too many kinds of animation. The sign-in street and check-in desk are illustrations, not loaders, and stay animated by the user's choice. | `src/components/logo-loader.tsx`, `src/components/ui.tsx`, `src/app/loading.tsx`, `src/app/globals.css` |
| D-65 | 2026-12-28 | _(superseded by D-67)_ **The app download prompt opens once per tab session and only while an APK is published.** It reads `GET /api/mobile/version` and links to that release's `apkUrl`; never shown on iPhone or iPad. | The user wants it each time the web app is opened. The build-time link alone can't tell whether a release exists (it answered 404). Rejected: on every page load (repeats on refresh), "don't show again" (not asked for). Tradeoffs: one more request per session; people who already installed the app still see it, because a browser can't tell. | `src/components/app-download-prompt.tsx`, `src/app/(app)/layout.tsx` |
| D-66 | 2026-12-29 | _(superseded by D-67)_ **The app download prompt shows only on Android.** Amends D-65, which also showed it on desktop. | The user doesn't want it on laptops, where the APK can't be installed. The sidebar link and dashboard card still offer the download there. Tradeoff: an Android browser in desktop-site mode hides "Android" from the user agent, so it gets no prompt. |
| D-67 | 2026-12-29 | **The web app has no app download prompt.** Supersedes D-65 and D-66. The sidebar link and dashboard card stay, and `GET /api/mobile/version` stays because the mobile updater reads it. | The user asked to remove the popup. Tradeoff: Android users of the web app find the app only through the sidebar or dashboard. | `src/app/(app)/layout.tsx` |
| D-68 | 2026-12-30 | **The product is named PeopleHub.** The settings route is `/configure-peoplehub`; a non-permanent redirect maps the old `/configure-peopleshub` path. | The user asked to rename PeoplesHub to PeopleHub everywhere. Tradeoff: the old route stays reachable only through the redirect in `next.config.ts`; the redirect can be removed once no links or bookmarks use the old path. | `next.config.ts`, `src/app/(app)/configure-peoplehub/`, `mobile/app.json`, `mobile/.github/workflows/release-android.yml` |
| D-69 | 2026-12-30 | **Events combines computed celebrations with stored announcements.** Birthdays (`EmployeeProfile.dateOfBirth`) and work anniversaries (`Employee.joinDate`, completed years > 0) are computed per requested `YYYY-MM` with Feb 29 clamped to Feb 28 in non-leap years; announcements are `Announcement` rows that must carry an `EventTag`. Default tags (`BIRTHDAY`, `ANNIVERSARY`, `GENERAL`) are seeded once per organization via `Organization.eventTagsSeeded` and keep their `systemKey` after a rename; tags can be added, renamed and deleted, but deleting one in use returns 409 `TAG_IN_USE`. Posting and tag management need the new `events.post` permission; reading the page is open to every member and Events is not a plan module. A daily `EVENT_REMINDER` digest goes to every holder of `events.post` (one per recipient per 20 hours). | The owner asked for birthdays, work anniversaries, permission-gated announcements with editable/deletable/addable tags and reminders. Computed celebrations follow profile edits immediately and need no rows; a stable key keeps automatic-event labels tied to renamed defaults, mandatory tags avoid untagged announcements, and guarding in-use tags keeps the rule consistent. Rejected: storing celebration rows (stale on profile edits), gating the module in plans (events are basic company communication), and a hard-coded tag list (the owner asked for editable tags). Tradeoff: deleting every tag makes posting impossible until one is added. | `prisma/schema.prisma`, `prisma/migrations/20261230000000_events`, `src/lib/events.ts`, `src/lib/events-catalog.ts`, `src/lib/jobs/event-reminders.ts`, `src/lib/permissions.ts`, `src/app/api/events/`, `src/app/(app)/events/page.tsx` |
| D-70 | 2026-12-30 | **The expanded sidebar has no PeopleHub logo row; the mark appears only in the collapsed icon rail.** The logo `SidebarMenuItem` is `hidden group-data-[collapsible=icon]:block`, so the expanded header starts with `OrgSwitcher`. The wordmark is corrected to "PeopleHub" in `Logo` and `LogoSplash`. | User asked to stop the PeopleHub logo staying pinned at the top of the web sidebar and taking extra height. Hiding it while expanded frees the 56px row and the 8px header gap; keeping the mark in the icon rail preserves brand and a home link when labels are hidden. Rejected: scrolling header with content (still occupies space at the top), only shrinking it. Tradeoff: expanded web and mobile drawer sidebars have no logo; auth and loading screens keep it. | `src/components/nav-sidebar.tsx`, `src/components/logo-splash.tsx` |
| D-71 | 2026-12-30 | **The web Events page is one social-style feed, not grouped cards.** `buildEventFeed()` merges birthdays, work anniversaries and announcements, newest first. Celebrations become posts on the day itself, so upcoming ones are not listed. It loads 3 months at a time, up to 12. Amends the web layout of D-69; the API is unchanged. | The user wants the page to read like social media posts, without groups. Future-dated posts at the top of a newest-first feed would hide current ones. Merging in the client keeps `GET /api/events` as the mobile app uses it. Tradeoffs: no view of upcoming birthdays on the web, and one request per month loaded. Mobile follows the same design. | `src/lib/event-feed.ts`, `src/app/(app)/events/` |
| D-72 | 2026-12-30 | **Combining leave types is a mode the employee can always choose, not only a fix for a short balance.** "Combine leave types" shows whenever the organization has two or more active types; opening it hides the Leave type and Duration fields, and the rows survive date changes. | Users want to mix types (e.g. a Work From Home type and casual leave) even when one type covers the dates. The API already took any valid split, so only the form changed. Tradeoffs: after a date change the employee corrects the day counts, because re-splitting would overwrite what they typed; the API limits stay (each type once, whole days, 2 to 5 types). | `src/lib/leave-parts.ts`, `src/app/(app)/leave/page.tsx` |
| D-74 | 2027-01-02 | **A phone has one `PushDevice` row per employee of the signed-in login** (unique `(token, employeeId)`, was `token`); the push `data` carries `organizationId` and the app switches to it on tap. | One login in several organizations only heard from the active one. Two different logins at once would need multi-account sessions in the app, not built. | `src/lib/push.ts`, `prisma/migrations/20270102000000_push_device_per_employee` |

---

## 3. Daily journal

### 2027-01-02: Push from every organization of a login; announcements notify

**Changed**
- `PushDevice.token` was unique, so switching organization moved the phone → `registerPushDevice()` writes one row per organization the login is a member of and has a linked employee in.
- `POST /api/events` only logged activity → it also calls `notify()` with the new type `ANNOUNCEMENT_POSTED` for every active, joined employee except the author (in-app, push, and email unless turned off).
- Mobile: tapping a push from another organization switches to it before opening the screen.

**Decisions:** D-74

**Commits:** not committed yet

**Verified:** `tsc` clean (web and mobile); migrations applied to an empty local Postgres; `push`, `notification-catalog`, `notifications` and `notification-events` tests 18/18. Not tested: delivery to a real phone, the org switch on a device.

**Follow-ups:** apply `20270102000000_push_device_per_employee` to Supabase **before** deploying (the new upsert needs the composite index); publish the app change with the `ota` tag; shift reminders still depend on the irregular GitHub Actions schedule.

### 2026-12-30: "Combine leave types" is always available

**Changed**
- `ApplyTab` in `/leave` rendered "Combine leave types" only when `!preview.covered` (the chosen type's balance fell short) → it shows whenever there are two or more leave types. The amber "Not enough …" message still appears in the same box when the balance is short.
- The preview effect called `setParts(null)` on every type or date change, which closed the breakdown → the rows are kept, and "N of M days" turns red until they add up.
- While combining, the Leave type and Duration fields are hidden and `dayPart` is set to `FULL`. Dates with fewer working days than rows get an explanation.
- The prefill moved from the click handler to `initialParts()`. When one type covers the dates it gives that type all but the last day and the next type with a balance one day.
- No API, schema or permission change: `POST /api/leave/requests` with `parts` already accepted this.

**Decisions:** D-72

**Key files:** `src/lib/leave-parts.ts`, `src/app/(app)/leave/page.tsx`, `src/lib/__tests__/leave-parts.test.ts`

**Commits:** not committed yet

**Verified:** typecheck and lint clean; 231 tests pass, 148 DB-gated skipped. The page was driven in headless Chrome with mocked API data (one day, half day, date change, 2 casual + 3 work from home and its POST body, short balance, back to one type). Not checked signed in or against the real API.

**Mobile:** `../mobile` has the same change in `leave/apply.tsx` and `src/lib/leave.ts`. Typecheck and lint clean, and the `initialParts` tests pass against its copy. Not run on a device.

**Follow-ups:** work from home can only be combined where the organization has a leave type for it (Leave → Admin); it isn't one of the default types.

### 2026-12-30: Events page is a social-style feed

**Changed**
- `/events` showed separate Birthdays, Work anniversaries, Announcements and Tags cards with a month switcher → one centred column of posts, newest first, with "Show earlier posts".
- The announcement form was always open and edits happened in it → a "Share an update with everyone" bar opens the form, and a post is edited in place from its "…" menu. The default tag is now General instead of the first tag (Birthday).
- Tag management was a card on the page → a "Manage tags" dialog. Delete is disabled for tags in use. `window.confirm` → `useConfirm`.

**Decisions:** D-71

**Key files:** `src/lib/event-feed.ts`, `src/app/(app)/events/{page,feed-post,post-form,tag-dialog}.tsx`, `src/lib/__tests__/event-feed.test.ts`

**Commits:** not committed yet

**Verified:** typecheck and lint clean; 225 tests pass, 148 DB-gated skipped. The page was rendered in headless Chrome with mocked API data (light, dark, 500px wide, empty, form, tag dialog, loading earlier posts). Not checked signed in; posting, editing and deleting were not run against a real API.

**Mobile:** the Events tab in `../mobile` now uses the same feed (`src/lib/event-feed.ts`, `src/hooks/use-event-months.ts`, `src/components/events/`). Typecheck, `expo lint` and `expo export -p android` pass. The screen was rendered in headless Chrome through `react-native-web` with stubbed data: feed, dark mode, posting, editing, tag dialog, earlier posts and missing months offline. Not run on a device.

**Follow-ups:** keep the two `event-feed.ts` copies in step. `listAnnouncements()` returns the latest 50 only, so older announcements never reach the feed.

### 2026-12-30: Fixed Events migration missing Organization.eventTagsSeeded

**Changed**
- `prisma/migrations/20261230000000_events/migration.sql` seeded default tags and then updated `Organization.eventTagsSeeded` without ever adding the column → added `ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "eventTagsSeeded" BOOLEAN NOT NULL DEFAULT false;` before the seed and update.
- Prisma 7.4+ commits each PostgreSQL statement separately, so a failed run can leave earlier statements applied and record the migration as failed → made the whole migration re-runnable: `CREATE TABLE IF NOT EXISTS`, `CREATE ... INDEX IF NOT EXISTS`, constraint creation guarded by `pg_constraint` checks in a `DO` block, tag seed uses `ON CONFLICT DO NOTHING`, and the flag update only touches unset organizations.

**Decisions:** none (fixes the D-69 migration)

**Key files:** `prisma/migrations/20261230000000_events/migration.sql`

**Commits:** not committed yet

**Verified:** `npx prisma validate` passes; the SQL was first executed in the production recovery below.

**Production recovery (approved by the user):** `migrate deploy` stopped with `P3009` because the first run had failed with `42703` (`eventTagsSeeded` missing), leaving the tables, indexes, foreign keys and 12 tags in place, but no column and RLS off. Ran `npx prisma migrate resolve --rolled-back 20261230000000_events`, then `npx prisma migrate deploy`. Afterwards `prisma migrate status` reports the schema up to date; the column exists and is `true` for all 4 organizations, there are still 12 tags (no duplicates), and RLS is on for `EventTag` and `Announcement`.

**Follow-ups:** commit the corrected migration, whose checksum is now the one recorded in production; don't edit that file again. Deploy the Events code.

### 2026-12-30: Sidebar logo row hidden on expanded web

**Changed**
- The expanded web sidebar rendered a pinned `h-14` PeopleHub logo row above `OrgSwitcher` → the logo `SidebarMenuItem` is `hidden group-data-[collapsible=icon]:block`, so the expanded header starts with the organization switcher and frees 64px of vertical space. The collapsed icon rail still shows the mark with a `"PeopleHub home"` tooltip.
- `Logo` and `LogoSplash` still rendered the old `"PeoplesHub"` wordmark after D-68 → both now render `"PeopleHub"`.

**Decisions:** D-70 (new; amends D-68's missed logo renderings)

**Key files:** `src/components/nav-sidebar.tsx`, `src/components/logo-splash.tsx`

**Commits:** not committed yet

**Verified:** `npx tsc --noEmit` clean; `npm run lint` 0 errors (5 pre-existing warnings); no remaining `Peoples` in `src/`. Not clicked through in a browser.

**Follow-ups:** none.

### 2026-12-30: Events (birthdays, work anniversaries, announcements), live work mode and Team placement

**Changed**
- There was no company Events surface �+' new `/events` page and `GET/POST /api/events`, `PATCH/DELETE /api/events/[id]`, `GET/POST /api/events/tags`, `PATCH/DELETE /api/events/tags/[id]`. `GET /api/events?month=YYYY-MM` returns computed birthdays/anniversaries (active employees; Feb 29 clamped to Feb 28 in non-leap years; anniversary `years > 0`), latest 50 announcements, tags with counts and `canPost` (holder of `events.post`). Posting, editing, deleting announcements and adding/renaming/deleting tags need `events.post`; a tag in use returns 409 `TAG_IN_USE`; duplicate names (case-insensitive) return 409 `DUPLICATE`. All mutations write activity (`events.announcement_created/updated/deleted`, `events.tag_created/updated/deleted`).
- Schema/migration `20261230000000_events` (**not applied yet**): `EventTag`, `Announcement`, `Organization.eventTagsSeeded`; default tags seeded once (including existing organizations in the migration). RLS enabled. `deleteOrganization()` now deletes announcements and tags before employees (Restrict FKs).
- Notifications: new type `EVENT_REMINDER` and group `Events` in the catalog; the daily cron sends one digest of today's birthdays/work anniversaries to each holder of `events.post` (20h dedupe), returned as `eventsReminded`.
- Permissions: new `events.post` (Organization group, not in the default HR/Member presets; admins hold everything).
- Dashboard Team ordering and manager presence: web `dashboard/page.tsx` and `dashboard/mobile-home.tsx` and mobile Home now merge `GET /api/attendance/reports`' new `manager` field with `members` (deduped) and place Team directly below the punch card. `visibility.ts` is unchanged: only the direct manager is added, never the upward chain.
- Live work mode: new `useLiveWorkMode()` hook reads `/api/locations` and browser geolocation on mount/visibility change and returns `OFFICE`/`REMOTE`; both web dashboard punch cards prefer it over the saved `today.workMode` and render an Office chip in green. Mobile `PunchCard` shows the live geofence status in green too, and drops the late-check-in and duplicate location lines.
- Mobile navigation: new Events tab (`(tabs)/events.tsx`) with the same month navigation, celebrations, announcement CRUD and tag manager; the People tab is hidden (`href: null`) while `/people` stays reachable from a new More row; `/events` maps to the new route and `/api/events?month=...` joins the sync warmup keys.
- Contract: `openapi/peoplehub.yaml` gains the Events tag, schemas (`EventPerson`, `BirthdayEvent`, `AnniversaryEvent`, `EventTag`, `EventAnnouncement`, `EventsMonthResponse`), four paths, `events.post` in the `Permission` enum, `EVENT_REMINDER`/`Events` in email types and `events` in activity categories; spec lint reports no issues.

**Decisions:** D-69 (new)

**Key files:** `prisma/schema.prisma`, `prisma/migrations/20261230000000_events/migration.sql`, `src/lib/events.ts`, `src/lib/events-catalog.ts`, `src/lib/jobs/event-reminders.ts`, `src/lib/jobs/daily.ts`, `src/lib/permissions.ts`, `src/lib/validators.ts`, `src/app/api/events/`, `src/app/(app)/events/page.tsx`, `src/hooks/use-live-work-mode.ts`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/dashboard/mobile-home.tsx`, `src/components/nav-sidebar.tsx`, `openapi/peoplehub.yaml`; mobile `src/app/(app)/(tabs)/events.tsx`, `_layout.tsx`, `more.tsx`, `src/components/tab-bar.tsx`, `src/components/punch-card.tsx`, `src/lib/types.ts`, `src/lib/links.ts`, `src/lib/sync/engine.ts`

**Commits:** not committed yet

**Verified:** `npx tsc --noEmit` clean in both apps; `npm run lint` 0 errors in `peoplehub` (5 pre-existing warnings) and `expo lint` clean; `npm test` 219 passed / 148 skipped (41 files passed, 9 skipped; DB-gated), including 4 new unit tests in `src/lib/__tests__/events.test.ts`; `postman spec lint openapi/peoplehub.yaml` reports no issues. Not clicked through in a browser, not run on a device, and no DB-backed Events test was run because local `.env` points at production.

**Follow-ups:** apply migration `20261230000000_events` before deploying; rebuild the mobile app for the new tab and native-independent JS changes; optionally add DB tests for events mutations and reminder dedupe against a throwaway Postgres.

### 2026-12-30: Renamed PeoplesHub to PeopleHub

**Changed**
- The brand read "PeoplesHub" in the web app, mobile app, docs, Android project, setup guide and release assets → now "PeopleHub" everywhere. The settings route `/configure-peopleshub` moved to `/configure-peoplehub` (`src/app/(app)/configure-peoplehub/`), with a non-permanent redirect from the old path in `next.config.ts`. The setup guide PDF was rebuilt as `setup-guide/PeopleHub-Setup-Guide.pdf`.

**Decisions:** D-68 (new)

**Key files:** `next.config.ts`, `src/app/(app)/configure-peoplehub/`, `src/components/nav-sidebar.tsx`, `src/lib/plans.ts`, `src/lib/permissions.ts`, `src/lib/email/settings.ts`, `mobile/app.json`, `mobile/.github/workflows/release-android.yml`, `mobile/src/lib/app-update.ts`, `setup-guide/source/build.py`

**Commits:** not committed yet

**Verified:** no `peopleshub` left in tracked source, config or docs; setup guide PDF rebuilt with ReportLab.

### 2026-12-29: App download prompt removed

**Changed**
- Signed-in pages opened the `AppDownloadPrompt` dialog on Android once per tab session → the component and its mount in the `(app)` layout are deleted (user request). The sidebar link, dashboard card and `GET /api/mobile/version` are unchanged.

**Decisions:** D-67 (supersedes D-65, D-66)

**Key files:** `src/app/(app)/layout.tsx`, `src/components/app-download-prompt.tsx` (deleted)

**Commits:** not committed yet

### 2026-12-29: App download prompt only on Android

**Changed**
- `AppDownloadPrompt` opened on every non-Apple-mobile device, including laptops → it now returns early unless the user agent contains `Android`; the desktop-only sentence is gone (user request).

**Decisions:** D-66

**Key files:** `src/components/app-download-prompt.tsx`

**Commits:** not committed yet

**Verified:** `eslint` clean; `tsc` reports errors only in stale `.next/dev` types. Not checked in a browser.

### 2026-12-28: Prompt to download the Android app

**Changed**
- The app was offered only by the sidebar link and a dashboard card → signed-in pages also open a dialog, `AppDownloadPrompt`, once per tab session (user request).

**Decisions:** D-65 (new)

**Key files:** `src/components/app-download-prompt.tsx`, `src/app/(app)/layout.tsx`

**Verified:** tsc and eslint clean. In headless Chrome on a temporary page with a fake release manifest: shown on desktop and Android, not on iPhone; "Not now" closes it and a refresh doesn't bring it back. Not checked on signed-in pages.

**Follow-ups:** no release is published yet, so the prompt stays hidden and the existing download links answer 404.

### 2026-12-28: One loading animation, the PeopleHub logo

**What changed (before → after)**

- `Spinner` (`src/components/ui.tsx`): two counter-spinning rings, a pulsing dot and three bouncing dots → the logo drawing itself on a loop. Same export, so call sites are unchanged.
- Root `loading.tsx` and the dashboard's first load: `DeskSetupScreen` (removed, with its `setup-*` CSS) → `LogoLoadingScreen`.
- Loading toast icon (`src/components/ui/sonner.tsx`): spinning `Loader2Icon` → the same logo.
- The ribbon and head geometry moved from `logo-splash.tsx` to `AnimatedLogoMark` in the new `logo-loader.tsx`. With reduced motion, loaders show the finished mark, still.

**Decisions:** D-64 (new; supersedes D-53, D-54)

**Key files:** `src/components/logo-loader.tsx`, `src/components/logo-splash.tsx`, `src/components/office-scene.tsx`, `src/components/ui.tsx`, `src/components/ui/sonner.tsx`, `src/app/loading.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/globals.css`

**Verified:** tsc clean, eslint 0 errors on the changed files. `Spinner` and `LogoLoadingScreen` rendered with the compiled CSS in headless Chrome at ten points of the loop, light and dark, plus reduced motion. Not checked on signed-in pages.

**Follow-ups:** the mobile app still has its own `Spinner` and `DeskSetupScreen`.

### 2026-12-28: Mobile attendance log uses the web's table layout

**Changed**
- Mobile `MyAttendance` drew compact `DayRow`s and icon `StatTile`s; F4 had matched only the order and the end date → `LogTable` shows the web's six columns in a horizontal `ScrollView`, and `Stat` copies the web's dot tiles (user request). No web or API change.

**Decisions:** recorded in mobile `docs/DECISIONS.md`

**Key files:** mobile `src/app/(app)/(tabs)/attendance.tsx`

**Commits:** not committed yet

**Verified:** VERIFY_PLACEHOLDER

**Follow-ups:** none

### 2026-12-28: Logo redesign and opening animation

**Changed**
- The mark was an H of two panels with antennae and side figures, and looked like an insect (user request) → one unbroken ribbon forming three people arm in arm, in one flat blue (lighter on dark). "Hub" in the wordmark went from a gradient to the same blue.
- `Logo` loaded `mark-*.png` → it loads the new `mark-*.svg`. The PNGs keep their file names; `mark-*.png` are now 232×192.
- `dark-people-hub-logo.png` had leftover background texture and a sparkle in its pixels → clean transparent art. Lockups set the wordmark in Geist Bold, as outlines.
- `favicon.ico` (16, 32, 48, 64) and `apple-icon.png` (white mark on a blue tile) redrawn.
- Opening the app went straight to the page or the desk loader → `LogoSplash` first draws the ribbon, lands the three heads and shows the name, then fades out (2.4 s, once per tab session, skipped with reduced motion).

**Decisions:** D-62, D-63 (new)

**Key files:** `public/brand/*`, `src/app/favicon.ico`, `src/app/apple-icon.png`, `src/components/logo-splash.tsx`, `src/components/inline-script.tsx`, `src/components/nav-sidebar.tsx`, `src/app/layout.tsx`, `src/app/globals.css`

**Commits:** not committed yet

**Verified:** tsc and eslint clean on the changed files. `/sign-in` in headless Chrome on a local dev server, light and dark: animation frames, not replayed on reload, not shown with reduced motion, no console errors. Signed-in pages not checked.

**Follow-ups:** the mobile app (`../mobile/assets/images`) has its own copies of the brand art and its own native splash, not changed here.

### 2026-12-28: Reporting managers can approve without a separate role

**Changed**
- `effectivePermissions()` looked only at the org role or custom role → a fourth argument, `hasReports`, adds `REPORTING_MANAGER_PERMISSIONS`. `sessionForMember()` passes it from a count of active direct reports; `employeesWithPermission()` from `_count.reportees`.
- `resolveApprover(id, module)` sent the request to HR when the manager's role lacked `<module>.approve_team` → `resolveApprover(id)` checks only that the manager is active and has a login (`canDecide`). Removed `canApproveFor` and the role lookup it needed.
- The Member role's description on `/roles` says reporting managers can always approve for their direct reports.

**Decisions:** D-61 (new; amends D-17)

**Key files:** `src/lib/permissions.ts`, `src/lib/authz.ts`, `src/lib/access-roles.ts`, `src/lib/approvals.ts`, `src/lib/__tests__/approvals.test.ts`, `src/lib/__tests__/permissions.test.ts`

**Commits:** not committed yet

**Verified:** tsc and eslint clean; full suite on a throwaway Postgres: 353 passed, 6 skipped, 4 failed. The same 4 fail on the unmodified commit (`attendance-jobs` auto-logout, `email-settings` type list, two in `leave-shorten`). Not clicked through in a browser.

**Follow-ups:** none; no migration needed.

### 2026-12-28: Push notifications and in-app updates for the mobile app (F4)

**Changed**
- `notify()` created the in-app notification and emailed it → it also pushes to the recipients' phones. New table `PushDevice`, route `POST /api/me/push-devices`; `RequestIdentity` now carries `sessionId`.
- The app had no way to learn about new versions → public `GET /api/mobile/version`, read from `version.json` on the GitHub release.
- Mobile: update card with in-app download and installer, forced update screen, push registration and tap handling; attendance log and Upcoming events now match the web.

**Decisions:** D-59, D-60

**Key files:** `src/lib/push.ts`, `src/lib/mobile-release.ts`, `src/lib/notifications.ts`, `src/app/api/me/push-devices/route.ts`, `src/app/api/mobile/version/route.ts`; mobile `src/lib/app-update.ts`, `src/lib/push.ts`, `src/hooks/use-push.tsx`

**Commits:** not committed yet

**Verified:** `tsc` and spec lint clean, `eslint` 0 errors; full suite on a throwaway local Postgres, with 4 failures that also occur on the unmodified commit (`attendance-jobs`, `email-settings`, 2 in `leave-shorten`). On an Android emulator against a local server, a debug build updated itself from versionCode 10007 to 10008 (cancel, retry, checksum, reused download, sign-in kept). Push registration and sign-out cleanup were checked through the API with a made-up token. Not tested: real push delivery (no Firebase project yet) and the release workflow's `version.json` step.

**Follow-ups:** ~~apply `20261228000000_push_devices` to Supabase before deploying~~ (applied 2026-12-28, after the deploy; until then `POST /api/me/push-devices` failed with `P2021`); a real push to an Android 14 phone on app 1.0.9 was then delivered); Firebase project and FCM key (mobile `RELEASING.md`); ~~publish a release~~ (Android 1.0.10 published 2026-12-29).

### 2026-12-28: Approvers open Regularizations on their team's requests

**Changed**
- `RegularizationsTab` always started with `scope = "mine"`, so a manager following the `REGULARIZATION_SUBMITTED` link (`/attendance?tab=Regularizations`) saw "No correction requests" until they switched to "My team" → the `useState` initializer now picks `"team"` for holders of `attendance.approve_team` / `attendance.approve_all`. The parent passes `key={String(isApprover)}` so the tab remounts once `/api/me` has loaded the permissions.

**Decisions:** none (L1-only routing with the HR fallback is unchanged)

**Key files:** `src/app/(app)/attendance/page.tsx`

**Commits:** not committed yet

**Verified:** tsc and eslint on the changed file; unit tests pass (DB-backed tests skipped, no local database); not clicked through in a browser.

**Follow-ups:** the reported request had already been approved by an admin (`attendance.approve_all`), so it was no longer pending for the manager; whether it was first routed to the manager is unknown, because `decideRegularization()` overwrites `approverId` with the decider; mirror the default scope on mobile (M5).

### 2026-12-28: Organization dropdown only with two or more organizations

**Changed**
- `OrgSwitcher` in the sidebar was always a dropdown, even with nothing to switch to → it shows the organization logo and name as a plain label, and becomes a dropdown once `useListOrganizations` has loaded at least two organizations (user request).
- The organization name form's success message pointed to the switcher → it now says "Reload to see it across the app."

**Decisions:** none

**Key files:** `src/components/nav-sidebar.tsx`, `src/app/(app)/organization-management/org-profile-form.tsx`

**Commits:** not committed yet

**Verified:** tsc and eslint on the changed files; not clicked through in a browser.

**Follow-ups:** none

### 2026-12-24: Activity log for organization admins (T22)

**Changed**
- **Table (`prisma/schema.prisma`, new migration `20261227000000_activity_log`):** before, nothing recorded who changed what (only leave balance adjustments had a ledger). Now `ActivityLog` holds actor, source (`APP`, `AI_ASSISTANT`, `SYSTEM`, `PLATFORM`), action (`<category>.<event>`), target, summary and before/after `changes`. RLS on; removed only by `deleteOrganization()`.
- **Writing:** every organization-level mutating route records after saving; edits record only fields whose value changed, and a save that changes nothing records nothing. Jobs record automatic check-outs and re-routed approvals. MCP tools go through the same handlers, marked by `Session.viaAssistant`. A replayed offline punch is recorded once.
- **Sign-ins and membership (`src/lib/auth.ts`):** `session.create.after`, `hooks.after` (`set-active`, `leave`, `update-member-role`) and organization hooks (created, invitation accepted or declined). `activity-record.ts` is split from `activity.ts` because `activity.ts` → `db.ts` → `request-auth.ts` → `auth.ts` would be a cycle.
- **Reading:** `GET /api/activity` (keyset pagination on `createdAt`, `id`; filters by category, source, person, text, and days in the viewer's time zone) and the `/activity` page, linked in the Admin section of the sidebar.
- **Contract:** `/api/activity` and `ActivityItem` in `openapi/peoplehub.yaml`; one request added to the Postman collection.
- **UI tweaks (user request):** employee detail cards now stack below `xl` (`lg:grid-cols-3` → `xl:grid-cols-3` in `src/app/(app)/employees/[id]/page.tsx`, `profile-sections.tsx`, `leave-balances.tsx`); the "Upload policy" button no longer shows the plus icon (`src/app/(app)/dashboard/policies-card.tsx`); the attendance month table hides `UPCOMING` days after today and lists oldest → today (`src/app/(app)/attendance/page.tsx`); a `Flexible…` shift renders as `Flexible · start–end` in the employee Details card (`shiftLabel` in `src/app/(app)/employees/[id]/page.tsx`).

**Decisions:** D-57 (new), D-58 (new)

**Key files:** `src/lib/activity.ts`, `src/lib/activity-record.ts`, `src/lib/activity-catalog.ts`, `src/app/api/activity/route.ts`, `src/app/(app)/activity/`, `src/lib/auth.ts`, `src/lib/__tests__/activity*.test.ts`

**Commits:** none yet

**Verified:** on a throwaway Postgres 16 container: full suite 344 passed, 6 skipped, 2 failed; the same 2 (`attendance-jobs.test.ts` auto-logout, `email-settings.test.ts` type list) fail on unmodified `31473fa`. `tsc` clean, `eslint src` 0 errors, `next build` passes, spec lint clean. Production build driven in headless Chrome: list, expand, load more, search, category filter, empty state, 390 px width; a non-admin gets 403 from the API and a redirect from the page. Production not touched.

**Follow-ups:** apply the migration with `npx prisma migrate deploy` before the new code serves traffic; the log starts empty (no backfill); decide on retention if the table grows; fix the 2 failing tests.

### 2026-12-24: Request-scoped auth memo, batched attendance report and Employee indexes

**Changed**
- **Per-request memo (`src/lib/request-memo.ts`, new):** before, React `cache()` was a no-op in Next 16 Route Handlers (probe route returned `{"a":1,"b":2,"calls":2}`), so every tenant-scoped Prisma op awaited `activeOrgId()` and re-resolved its own session/identity; `route()` also re-ran `resolve()` for the plan gate and handlers. Now `route()` (`src/lib/authz.ts`) runs inside `withRequestMemo()` backed by `AsyncLocalStorage`, and `readIdentity` (`request-auth.ts`), `resolve` (`authz.ts`) and the timezone/org-settings lookups (`timezone.ts`) use `memo()`. RSC still relies on the surrounding React `cache()` wrapper (no ALS store → plain call). Failed promises are evicted so errors aren't replayed. (D-55)
- **Org settings (`src/lib/timezone.ts`, `access-roles.ts`):** `organizationTimeZone`, `organizationWeekOff`, `organizationYearStart`, `currentCycleYear`, `locationWeekOff`, `employeeTimeZone`, `employeeWeekOff` and `organizationRoleDefaults` now share one `organizationSettings()` row read (`timeZone`, `weekOff`, `yearStartMonth`, `roleDefaults`) per request/employee, instead of repeatedly querying `Organization`/`Location`/`Employee`.
- **Attendance report (`src/lib/attendance.ts`, `src/app/api/attendance/report/route.ts`):** `getMonth()` now reads the employee once (location timeZone + weekOff) and issues its month queries in parallel; extracted row shaping into pure `monthRows()`. Added `getMonthSummaries(ids, ym)` which fetches employees, logs, leaves, holidays, org timezone and week-off in one batch and summarizes per employee, replacing the report's per-employee `getMonth()` fan-out (~6–8 queries each).
- **Indexes (`prisma/schema.prisma`, new migration `20261226030000_employee_tenant_indexes`):** `Employee` gets composite indexes on `(organizationId, status)`, `(organizationId, departmentId, status)` and `(organizationId, reportingManagerId, status)`. (D-56)
- **Attendance day rows (`src/app/(app)/attendance/page.tsx`):** the month table rendered API order (oldest first); it now sorts a copy by `date` descending so the newest day is at the top (today's lookup still uses the unsorted `days`).

**Decisions:** D-55 (new), D-56 (new)

**Key files:** `src/lib/request-memo.ts`, `src/lib/authz.ts`, `src/lib/request-auth.ts`, `src/lib/timezone.ts`, `src/lib/access-roles.ts`, `src/lib/attendance.ts`, `src/app/api/attendance/report/route.ts`, `src/lib/__tests__/request-memo.test.ts`, `prisma/schema.prisma`, `prisma/migrations/20261226030000_employee_tenant_indexes/migration.sql`

**Commits:** none yet

**Verified:** `npx tsc --noEmit` clean (cleared stale `.next/dev/types` referencing removed probe route); `npm run lint` 0 errors / 5 pre-existing warnings; `npm test` 201 passed, 133 skipped (DB-gated tests skipped); targeted run of `request-memo.test.ts`, `attendance.test.ts`, `timezone.test.ts` 30 passed, 3 skipped; `npx prisma validate` valid. No DB queries or app/browser timings run; production not touched.

**Follow-ups:** apply migration `20261226030000_employee_tenant_indexes` with `npx prisma migrate deploy` on deploy; measure real screen latency on a remote DB; remaining uncommitted WIP in `select-org`, `api/me`, `organization-choices` is unrelated to this change.

### 2026-12-23: Animated loaders replace skeleton placeholders

**Changed**
- **`Spinner` (`src/components/ui.tsx`):** previously rendered three `Skeleton` bars (`animate-pulse` placeholders); now renders an animated loader (two counter-spinning rings, pulsing centre dot, three bouncing dots, "Loading…" text, `role="status"`), so every existing `<Spinner />` loading state across pages shows the animation. Removed the `Skeleton` import from `ui.tsx` (shadcn's `SidebarMenuSkeleton` in `ui/sidebar.tsx` remains, unused by app code).
- **Leave balances loading (`src/app/(app)/leave/page.tsx`):** four pulsing skeleton tiles → `<Spinner />`. (D-54)

**Decisions:** D-54 (new)

**Key files:** `src/components/ui.tsx`, `src/app/(app)/leave/page.tsx`

**Commits:** none yet

**Verified:** `eslint` on both files (0 errors); visuals not checked in browser.

**Follow-ups:** check the spinner spacing inside cards and tables in the browser.

### 2026-12-23: Desk-setup loader replaces app structure during login load

**Changed**
- **Loading scene (user request):** dashboard client fetch showed the app shell (sidebar/header) with a `<Spinner />`; server navigation showed the shell as soon as `(app)/layout` resolved. Added `DeskSetupScreen` to `office-scene.tsx`: SVG of a person walking in while monitor, keyboard and plant pop onto the desk and the screen lights up (CSS keyframes `.setup-*` in `globals.css`).
- **Root `src/app/loading.tsx`:** root Suspense fallback renders `DeskSetupScreen` full-screen so the structure isn't shown while `(app)/layout` waits on session/timezone; returns `null` on `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/accept-invitation`, `/select-org`, `/consent`, `/no-access`, `/membership-inactive` so the login screen is unchanged.
- **Dashboard:** `if (loading) return <DeskSetupScreen overlay />;` (replaced `<Spinner />`); overlay is `fixed inset-0 z-50` with frosted background, hiding the mounted shell until data resolves. (D-53)

**Decisions:** D-53 (new)

**Key files:** `src/components/office-scene.tsx`, `src/app/loading.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/globals.css`

**Commits:** none yet

**Verified:** `eslint` on changed TS/TSX files (0 errors); animation not visually checked in browser.

**Follow-ups:** review animation in browser in both themes and on mobile widths.

### 2026-12-23: Frosted-glass sky-blue / royal-blue app background

**Changed**
- **Theme surface (user request):** the app background was a flat `--background` fill (white in light, near-black indigo in dark) → a fixed gradient backdrop on `body`: lighter sky-blue in the light theme, dark royal-blue in the dark theme, with soft radial highlights. `--background`, `--card`, `--sidebar`, `--popover`, `--secondary`, `--muted`, `--accent` and border/input tokens are now translucent tints so the gradient shows through, and the inset/sidebar/card/dialog/sheet/dropdown surfaces get `backdrop-filter: blur(22px) saturate(1.25)` via a central `data-slot` rule. (D-50)
- **Chosen dark colour:** the request named both light skyblue and dark royalblue for the dark UI; implemented the corrected second line — royal-blue in dark, lighter sky-blue in light, same frosted glass in both. Revert the dark `body`/`--background` values if the light-skyblue dark variant is wanted instead.

**Decisions:** D-50 (new)

**Key files:** `src/app/globals.css`

**Commits:** none yet

**Verified:** CSS-only change; `npm run lint` run (no CSS linting); not visually clicked through.

**Follow-ups:** check contrast of dialogs/popovers and the dark sidebar in both themes in the browser.

**Update (user request):** dark theme recoloured royal blue → navy blue (`oklch` hue ~252, lower chroma) with a denser white frost: extra white-alpha `linear-gradient` layer on `.dark body`, plus lighter translucent dark tokens for whiter glass fills. (D-51)

**Update (user request):** primary buttons (`--primary`, `--sidebar-primary`) recoloured from indigo (hue 277) to the backdrop's blue — sky-blue in light, brighter blue in dark; ring and `chart-1` tokens aligned to the same blue. (D-52)

### 2026-12-23: Clerk replaced by Better Auth (web and API)

**Changed**
- **Identity:** `auth()` / `clerkClient()` → `getRequestIdentity()` and Prisma queries on `User`, `Session`, `Account`, `Member`, `Invitation`. `src/proxy.ts` and `ClerkProvider` removed.
- **UI:** Clerk components → own pages (`/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/accept-invitation/[id]`, `/select-org`, `/consent`, `/account`), an organization switcher in the sidebar and a Members list (role change, remove) on `/organization`.
- **Integrations:** Google Calendar tokens from `Account` via `auth.api.getAccessToken`; MCP OAuth served by this app; platform console no longer syncs from Clerk.
- **Import:** `npm run auth:import` (dry run) / `-- --apply`.
- **Mobile:** untouched (D-41).

- **Migration safety:** `Organization.slug` was `NOT NULL` with no default, which would have broken organization inserts from the old release between `migrate deploy` and deploy → database default added (D-45).
- **Local database:** Podman container `peoplehub-db` (Postgres 16, port 5434, volume `peoplehub-data`), selected by `.env.local`. Old schema + seed (1 organization, 30 employees) → `pg_dump`, test restore, `migrate deploy`: same counts afterwards. An old-release insert without `slug` succeeded. `auth:import` dry run against the Clerk test instance: 14 users, 4 organizations, 14 memberships; one organization has no importable admin. Not applied.

- **Local run:** `auth:import -- --apply` against the local database (14 users, 4 organizations, 14 memberships, 13 Google accounts). `prisma/seed.ts` loaded only `.env` (production) → now `.env.local` first, like the import script. Mail goes to a Mailpit container `peoplehub-mail` (SMTP 1025, UI 8025).

- **Sign-in scene (user request):** `AuthShell` (all signed-out pages) was a brand panel beside the form → a centred card above a street of commuters with briefcases and rolling suitcases. **Check-in desk:** `TodayCard` (beside the clock; its monitor shows time worked, replacing the progress ring) and the mobile-web `PunchCard` show `DeskScene`: empty while `today.openSince` is unset; on check-in a person walks in, sits and types; on check-out they leave. Inline SVG + CSS keyframes (`src/components/office-scene.tsx`, `globals.css`), still under reduced motion. Checked with screenshots of `/sign-in` and a static render of both desk states; the signed-in dashboard itself wasn't viewed.

- **RLS on auth tables:** the two Better Auth migrations created their tables without row level security, against D-26 → new migration `20261226020000_auth_rls` (applied locally; every public table now has RLS). Cutover runbook in `docs/plans/better-auth-cutover.md`.

- **Vercel build after merging PR #2:** the conflict resolution kept `{children}` in the `OrgProfileForm` body but dropped it from the signature (TS2304, TS2322) → `children?: ReactNode` prop restored in `org-profile-form.tsx`. The same resolution had dropped the settings-split journal entry and its decision here; both are restored, the decision renumbered D-40 → D-46 because D-40 was taken by Better Auth.

- **Platform console (user request):** it only managed subscriptions and plans → each organization row now also has **Admins** (list, assign by email, remove, copy or revoke invitations) and **Delete** (typed name). New `DELETE /api/platform/organizations/[organizationId]` and `GET/POST/DELETE …/admins`, in `src/lib/platform-organizations.ts`, `src/app/platform/organization-dialogs.tsx`. Invitation creation moved from `/api/organization/invitations` to `src/lib/invitations.ts`, shared by both. New `deleteObjectsWithPrefix()` in `storage.ts`. Fixed on the way: `sendOrganizationInvitation()` ignored the `false` from `sendEmail()`, so `emailSent` was always `true`; it now returns it. Verified by `platform-organizations.test.ts` on the local database with storage and mail mocked; full suite has only the 2 known failures. **Caution:** `.env.local` uses a local database but the shared Supabase bucket, so deleting an organization locally removes real files under the same organization id.

- **Clerk wording (user request):** comments, seed messages, the platform console's empty state and the `clerkRole` parameters in `permissions.ts` still named Clerk → now name the organization, role or auth user (`orgRole`). No behaviour or schema change. Kept until mobile moves (D-41): `mobileIdentity()`, the `org:*` role mapping, `@clerk/backend`, `CLERK_*` and the `Employee.clerkUserId` column.

- **Import removed (user request):** the owner confirmed the production import has been run → `scripts/import-clerk.ts`, `src/lib/clerk-import.ts`, its test and `npm run auth:import` deleted (recoverable from git). `@clerk/backend` stays for `verifyToken` in `request-auth.ts`.

- **Active plans and organizations can't be deleted (user request):** before, `DELETE /api/platform/plans/[id]` deleted any plan without subscriptions and `deleteOrganization()` deleted any tenant → now an active plan returns 409 `PLAN_ACTIVE` and an organization whose subscription is ACTIVE and unexpired returns 409 `ORG_ACTIVE`; the console disables both Delete buttons with a hint. The org test now deactivates the trial subscription before deleting. (D-49)

**Decisions:** D-40 to D-45, D-47, D-48, D-49 (new), D-26 applied

**Key files:** `src/lib/{auth,auth-client,auth-db,request-auth,members,clerk-import}.ts`, `src/app/api/organization/*`, `src/app/api/mcp/route.ts`, `prisma/migrations/2026122601*`, `scripts/import-clerk.ts`, `openapi/peoplehub.yaml`

**Commits:** none yet

**Verified:** `tsc`, `eslint` (0 errors), `next build`, all migrations from scratch on a throwaway local Postgres, `vitest` 321 passed / 2 failed / 6 skipped (the 2 failures, in `attendance-jobs` and `email-settings`, also fail on the previous commit), a scripted live run of 41 checks (sign-up gate, verification, organization, invitations, roles, password reset, MCP OAuth) and 7 UI flows in headless Chrome. Not tested: Google sign-in and Calendar consent (needs real OAuth), the import against Clerk, a real MCP client, the mobile app.

**Follow-ups (cutover):** set `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET`; add `<url>/api/auth/callback/google` to the Google OAuth client; configure `EMAIL_PROVIDER` (verification and reset mail need it); back up, `prisma migrate deploy`, `npm run auth:import` then `-- --apply`, deploy, send new links to pending invitees. Not built: organization logo upload and "leave organization" (both came with Clerk's screens).

### 2026-12-22: Split settings into Configure PeopleHub and Organization management

**Changed**
- **Removed "Structure & branding" and the mixed Organization management page (user request, main branch only):** deleted `src/app/(app)/settings/page.tsx` and moved its cards into two pages. New `/configure-peoplehub` ("Configure PeopleHub") holds app-level settings: Google Calendar (`calendar-setting.tsx`), Email notifications (`email-setting.tsx`), Email events (`email-events-setting.tsx`) and AI assistant/MCP (`ai-assistant.tsx`). `/organization-management` ("Organization management") now holds the organization-related settings: `OrgProfileForm` (admin only), `BannerUpload`, `TimeZoneSetting`, `WeekOffSetting`, `YearCycleSetting`, and Departments/Designations `NameList`. Both pages are under the `settings` plan module; `/organization-management` now requires `org.structure` so HR keeps access (previously ADMIN-only) while the org profile form still renders only for ADMIN. Sidebar labels/icons and `LINK_MODULE` updated; `plans.ts` module label is "Configure PeopleHub"; `org.structure` permission label is "Manage organization settings". A `next.config.ts` redirect sends `/settings` to `/configure-peoplehub`; the test-email link and `docs/MCP.md` point to the new page. (D-46)

**Decisions:** D-46 (new)

**Key files:** `src/app/(app)/configure-peoplehub/`, `src/app/(app)/organization-management/`, `src/components/nav-sidebar.tsx`, `src/lib/plans.ts`, `src/lib/permissions.ts`, `src/lib/email/settings.ts`, `next.config.ts`, `docs/MCP.md`

**Commits:** none yet

**Verified:** `next typegen`, `tsc --noEmit`, `eslint src` (0 errors; pre-existing unused-disable warning in `attendance/page.tsx`), `npm test` (192 passed, 130 DB tests skipped).

**Follow-ups:** none.

**Update:** Moved the read-only **About** card to the bottom of `/organization-management` (after the banner, time-zone, week-off, year-cycle, departments and designations cards) by rendering the settings cards as `children` of `OrgProfileForm` before the About card; non-admins still see just the settings cards.

### 2026-12-22: 6-hour auto-logout after shift end

**Changed**
- **Auto-logout after shift (user request, web app only):** `autoLogoutAfterShift()` in `src/lib/jobs/attendance.ts` closes every open `AttendanceSession` once `shift end + 6h` has passed, recording the check-out at that deadline from the **check-in location only** (copies `checkInLatitude/Longitude/Accuracy`, keeps the check-in `workMode`/`officeLocationId`, raises no `RemoteWorkRequest`). Before, forgotten sessions were only closed by the daily job 16h+ into a later day (office at shift end, remote at check-in with no time). New `AttendanceLog.autoLogout` tag (migration `20261225000000_attendance_auto_logout`, implies `autoClosed`), `ATTENDANCE_AUTO_LOGGED_OUT` notification, monthly log shows "Auto-logout" (web `attendance/page.tsx`) and `serializeLog`/`getMonth`/`PunchLog` carry `autoLogout`. Approved regularization and admin edits clear it. Wired into `runDailyJobs` (fallback) and a new every-5-minutes cron `GET /api/cron/attendance-logout` called by `.github/workflows/attendance-auto-logout.yml`. No-shift employees stay on the existing 16h auto-close. `openapi/peoplehub.yaml` updated. (D-38)
- **Tests:** new DB test case in `src/lib/__tests__/attendance-jobs.test.ts` (office + remote session, grace boundary, copied check-out location, no remote request); `punch.test.ts` fixture includes `autoLogout`.

**Decisions:** D-38 (new)

**Key files:** `src/lib/jobs/attendance.ts`, `src/lib/jobs/daily.ts`, `src/app/api/cron/attendance-logout/route.ts`, `.github/workflows/attendance-auto-logout.yml`, `src/lib/attendance.ts`, `src/lib/attendance-admin.ts`, `src/lib/punch.ts`, `src/lib/notifications.ts`, `src/app/(app)/attendance/page.tsx`, `prisma/schema.prisma`, `prisma/migrations/20261225000000_attendance_auto_logout`, `openapi/peoplehub.yaml`

**Commits:** none yet

**Verified:** `prisma generate`, `tsc --noEmit`, `eslint` on changed files (0 errors; pre-existing warning in `attendance/page.tsx`), non-DB tests (`punch.test.ts`, `cron-route.test.ts`) 9/9. DB test not run (local `.env` is production Supabase). Mobile untouched, as requested.

**Follow-ups:** apply migration `20261225000000_attendance_auto_logout`; ensure `APP_URL` and `CRON_SECRET` repo secrets exist for the new GitHub Actions workflow (same as shift reminders).

### 2026-12-22: Email sent events — admin toggle

**Changed**
- **Pick which actions email (user request, web app only):** `Organization.emailDisabledTypes String[] @default([])` (migration `20261225010000_org_email_types`; empty = every notification emails, so existing orgs are unchanged). All 20 notification types now live in `src/lib/notification-catalog.ts` with group, label and description, shared by the server and Settings; `src/lib/notifications.ts` re-exports `NOTIFICATION_TYPES`. `notify()` still creates the in-app notification; `emailNotification()` skips the email when the org's disabled list contains that type (a missing org row means all on). New `GET`/`PUT /api/organization/email/types` (`org.email`, zod `emailTypesSchema` refusing unknown types), `getEmailTypePrefs`/`saveEmailTypePrefs` in `src/lib/email/settings.ts`, and a Settings card `EmailEventsSetting` (`src/app/(app)/settings/email-events-setting.tsx`) after the sender card: checkboxes per action, grouped under Leave / Attendance / Approvals / Shifts, with per-group turn-all and one Save. `sendTestEmail` is unaffected. `openapi/peoplehub.yaml` updated. (D-39)
- **Tests:** new unit test `notification-catalog.test.ts` (every notification type catalogued once); `email-settings.test.ts` gains `emailTypesSchema` cases and a DB case (disabled type creates the notification but sends no mail; re-enabling resets the list).

**Decisions:** D-39 (new)

**Key files:** `src/lib/notification-catalog.ts`, `src/lib/notifications.ts`, `src/lib/email/settings.ts`, `src/lib/validators.ts`, `src/app/api/organization/email/types/route.ts`, `src/app/(app)/settings/email-events-setting.tsx`, `src/app/(app)/settings/page.tsx`, `prisma/schema.prisma`, `prisma/migrations/20261225010000_org_email_types`, `openapi/peoplehub.yaml`

**Commits:** none yet

**Verified:** `prisma generate`, `tsc --noEmit`, `eslint` on changed files (clean), non-DB vitest for catalog/notifications 3 passed (email-settings DB suite skipped: local `.env` is production Supabase).

**Follow-ups:** apply migration `20261225010000_org_email_types`.

### 2026-12-21: offline idempotency, year cycle, MCP leave + employee self-service, status-change permission, this log

**Changed**
- **Idempotent writes (X8 server side):** `route()` in `src/lib/authz.ts` now honours an optional `Idempotency-Key` on any non-GET: the first 2xx is stored in `IdempotentRequest` and replayed; a concurrent duplicate gets 409 `IDEMPOTENCY_IN_PROGRESS`, the same key with a different body 422 `IDEMPOTENCY_KEY_REUSED`; failures release the key; the daily job prunes rows after 7 days. The mobile app's outbox depends on it. (D-29)
- **Dashboard:** `profile-card.tsx` tweaks; new `mobile-home.tsx` for the small-screen home; the sidebar user menu shows the person's designation (`Session.designation`, loaded in `authz.ts`) before the access-role name.
- **MCP leave tools:** `get_leave_balances` and `adjust_leave_balance` (through `POST /api/leave/adjustments`, `leave.adjust_balances`, never your own balance, not idempotent).
- **Year cycle (X9):** `Organization.yearStartMonth` (default 1) and `AdjustmentKind.CYCLE_CHANGE`; `src/lib/year-cycle.ts`; proration, carry-forward, the cross-year rule (`CROSS_YEAR`) and holidays follow the org cycle; `PATCH /api/organization { yearStartMonth }` runs `rebalanceForCycleChange`; Settings → Year cycle card; cycle labels on leave, profile and dashboard; MCP `get_company_setup.yearCycle`. (D-30)
- **Add a member:** the invite form and "add existing user" merged into one card (`organization/add-member.tsx`): people on the claimed company domain are added directly, anyone else gets an email invitation.
- **MCP employee self-service (X10):** first shipped with `get_my_attendance`, `check_in`, `check_out` (removed later the same day, see X13) plus `preview_leave`, `apply_leave` (single type or combined `parts`), `list_my_leave_requests`, `withdraw_leave`; `get_leave_balances.employee` optional (= you). All call the existing handlers (`/api/attendance`, `/check-in`, `/check-out`, `/api/leave/requests`, `/preview`, `/[id]/cancel`). Server instructions and the Settings AI-assistant card updated. Employees still need `org.mcp` to connect (D-21). (D-31)
- **Security fix (X11):** `PATCH /api/employees/[id]` let `employees.edit` change `status`, bypassing `employees.deactivate`, and reactivation skipped `assertWithinEmployeeLimit`. Both now enforced; the web UI never sends `status` in PATCH, so no UI change. (D-32)
- **Assistant check-in/out removed (X13):** `checkOut()` then kept the `workMode` set at check-in (replaced later the same day, see the check-out geofence bullet / D-37), and an assistant can't provide a trustworthy location, so the user chose to drop `check_in`, `check_out` and `get_my_attendance`. MCP self-service is now leave only; `SERVER_INSTRUCTIONS` tell the assistant to send people to the app for punches; the Settings AI-assistant card says so; `mcp-route.test.ts` asserts no punch tools are registered and the leave tools are. (D-35)
- **This log:** `docs/DEVLOG.md`, `scripts/devlog.mjs`, `.githooks/pre-commit`, `npm run devlog`, `prepare` hook install. (D-33)
- **Policies on the home dashboard:** new `Policy` model (migration `20261224000000_policies` + `20261224010000_policy_pdfs`, RLS on) storing `title`, `fileName`, `fileSize`; the PDF bytes live in the private bucket at `policyKey(orgId, id)` (`src/lib/storage.ts`, new `isPdf` + `MAX_POLICY_BYTES` 4 MB in `upload-limits.ts`). Routes: `GET /api/policies` (any member), `POST /api/policies` (multipart `title` + `file`, `policies.manage`), `PATCH /api/policies/[id]` (title and/or replacement PDF), `DELETE /api/policies/[id]` (deletes the object too), `GET /api/policies/[id]/pdf` (auth-checked stream, `Cache-Control: private, no-store`, inline with the original filename). Every member's dashboard (desktop and `mobile-home.tsx`) loads `/api/policies` in the snapshot and renders `dashboard/policies-card.tsx` with View PDF links; the upload form, Update (title/replace PDF) and Remove controls show only for sessions holding `policies.manage` (in `PERMISSION_GROUPS` → Organization; Clerk org admins get it via `ALL_PERMISSIONS`). OpenAPI updated. (D-36)
- **Dashboard layout:** `dashboard/page.tsx` now puts Upcoming holidays (`lg:col-span-1`) and Policies (`lg:col-span-2`) side by side in the 3-column grid, with the Calendar card above them spanning the full row (`lg:col-span-3`) so it no longer shares the row with holidays; the holidays list always uses the vertical `space-y-3` list and the now-unused `calendarShown` flag was removed.
- **Check-out geofence check:** before, `checkOut()` kept the check-in `workMode` and only stored the check-out coordinates; a session checked in at an office and punched out away from it produced no remote request, and `punchMessage` just warned about the mismatch. Now `checkOut()` runs `matchOfficeAt(location)` (outside the transaction) and `resolveEndedSessionMode(session.workMode, !!office)` decides the final mode: outside all office geofences or no location → session `workMode = REMOTE`; sticky remote means a remote check-in stays `REMOTE` even when checking out inside an office. `endedMode === "REMOTE"` runs the existing `RemoteWorkRequest` create/increment block (request back to PENDING), and `AttendanceLog.workMode` is updated with `combineWorkMode(endedMode)` so the day's stored mode matches its latest session. `POST /api/attendance/check-out` response shape is unchanged (`checkOutMode` still `null` without a location; the session is still treated as `REMOTE`); `punch.test.ts`/`punchMessage` need no change because the remote branch handles both cases. OpenAPI check-out description updated. (D-37)
- **Editable built-in roles (X12):** before, `/roles` listed only `AccessRole` rows, and what Manager / Member grant was hardcoded in `defaultPermissions()`. Now `Organization.roleDefaults` (JSONB, migration `20261223000000_role_defaults`) holds the org's own lists; `effectivePermissions(role, accessRolePermissions, overrides)` uses them for members with no custom role. Read in `sessionForMember` (only for non-admins without a custom role), `employeesWithPermission`, and approval routing (`roleLookup()` now memoises `{ roles, defaults }`, `canApproveFor(..., defaults)`). `GET /api/roles` adds `builtIn` (Org admin locked, Manager, Member, with `customized` and `memberCount` = people actually on that default); new `PUT /api/roles/defaults { role, permissions | null }` (org admins; null = reset; a single `jsonb ||` / `-` update so concurrent edits of the two roles don't clobber each other). Roles tab: "Built-in roles" section above custom roles, Org admin read-only, "Reset to default" when customized; Assign tab counts use the org's defaults. MCP: `update_built_in_role`, `get_company_setup.builtInRoles`. OpenAPI updated. (D-34)

**Key files:** `src/lib/idempotency.ts`, `prisma/migrations/20261221000000_idempotent_requests`, `src/lib/year-cycle.ts`, `prisma/migrations/20261222000000_year_cycle`, `prisma/migrations/20261224000000_policies`, `prisma/migrations/20261224010000_policy_pdfs`, `src/lib/policies.ts`, `src/app/api/policies/route.ts`, `src/app/api/policies/[id]/pdf/route.ts`, `src/app/(app)/dashboard/policies-card.tsx`, `src/lib/leave.ts`, `src/lib/timezone.ts`, `src/lib/mcp/tools.ts`, `src/lib/mcp/server.ts`, `src/app/api/employees/[id]/route.ts`, `src/app/(app)/organization/add-member.tsx`, `src/app/(app)/settings/year-cycle-setting.tsx`.

**Commits:** `3620f32` fixed design (idempotency + dashboard) · `86da280` fixed ui, added leaves MCP · `5e0625a` added Feature: month cycle customizable · `b6e5b67` merged invite and add existing user into add a member card · `7f51dda` added mcp for employees (X10 + X11) · the commit adding this log.

**Verified:** `tsc` and `eslint` clean; `postman spec lint` clean; `attendance.test.ts` + `punch.test.ts` 30/30 (including the 3 new `resolveEndedSessionMode` cases); MCP tests without a DB 8/8 (including the `tools/list` JSON Schemas). The new DB tests in `mcp.test.ts` (self-service flow, status-change permission) were **not run**: the local `.env` is the production database. Idempotency and year-cycle migrations were applied to Supabase on this day (the TODO entries written earlier still say "not yet applied").

**Follow-ups:** apply `20261224000000_policies` and `20261224010000_policy_pdfs` before deploying the Policies card (the dashboard GET `/api/policies` fails without the `Policy` table/columns), and make sure the `SUPABASE_STORAGE_BUCKET` (default `assets`) exists and is private (same bucket as photos/banner); apply `20261223000000_role_defaults` before deploying X12 (every non-admin session reads `Organization.roleDefaults`, so the code fails without the column); decide whether `org.mcp` should be in the employee/manager defaults (now a one-click change on `/roles` → Member) so employees can use the leave tools without a custom role; set the April cycle for orgs that need it in Settings → Year cycle.

### 2026-12-20: one work mode per day, check-out location feedback

**Changed**
- `combineWorkMode` stores the latest session's `OFFICE`/`REMOTE` instead of `HYBRID`; `effectiveDayMode` derives it on read for legacy rows. The `HYBRID` badge style was removed from `ui.tsx`. (D-28)
- `POST /api/attendance/check-out` also returns `checkOutMode` and `checkOutOffice` (via `matchOfficeAt`); `punchMessage` (`src/lib/punch.ts`) names where the check-out was recorded and warns when it disagrees with the session (e.g. a remote session checked out inside an office geofence).

**Key files:** `src/lib/attendance.ts`, `src/lib/punch.ts`, `src/app/api/attendance/check-out/route.ts`, `src/lib/__tests__/punch.test.ts`.

**Commits:** `71159c9` fixed logout messages (X7; "logout" here means the check-out punch messages).

**Verified:** +5 tests (`punch.test.ts`, `attendance.test.ts`), `tsc`/`eslint` on changed files. Web only; mobile untouched.

### 2026-12-17: Supabase cut-over, invitations, offline punch ids

**Changed**
- **Database and storage moved from Neon to Supabase** (D-26): `neon.ts` deleted; one-off scripts `scripts/migrate-db-from-neon.ts` (copy every row after `prisma migrate deploy`) and `scripts/copy-storage-from-neon.ts`; `src/lib/storage.ts` and `prisma.config.ts` repointed; Supabase helpers in `src/utils/supabase/`. Migration `20261216010000_enable_rls` turns on RLS with no policies for every public table.
- Migration `20261216000000_session_location_flags`: `AttendanceSession.locationFlags TEXT[]` (spoofing heuristics from `spoofFlags`, shown to reviewers).
- **Email invitations:** `GET/POST /api/organization/invitations` (Clerk organization invitations; the link signs the person up with the org already active; the Employee is created/linked on first visit).
- **Offline punches** (branch `feat/offline-punch-idempotency`, merged): `checkInClientId` / `checkOutClientId` (unique) on `AttendanceSession`, optional `occurredAt` clamped and ordered. (D-27)

**Key files:** `scripts/migrate-db-from-neon.ts`, `src/lib/storage.ts`, `src/lib/geo.ts`, `src/app/api/organization/invitations/route.ts`, `prisma/migrations/20261217000000_punch_client_ids`, `src/lib/validators.ts` (`punchBodySchema`).

**Commits:** `57d5161` added new database, added user invite · `14b41cd` added user invite and database migrated · `8fc3d36` accept client punch id and timestamp on check-in/out · `7ad6982` merge of the offline punch branch.

**Follow-ups:** Neon is frozen; nothing should write to it. Any new table needs `ENABLE ROW LEVEL SECURITY` in its migration.

### 2026-12-16: team presence, shift reminders on GitHub Actions

**Changed**
- `src/lib/presence.ts`: each person's current state (`IN` / `OUT` / `NOT_IN`) in their own time zone; `GET /api/attendance/reports` gives a manager their direct reports' status (one-directional, within L1 visibility); department attendance route updated; Employees tab lists all visible employees.
- The 5-minute shift-reminders cron moved from `vercel.json` to `.github/workflows/shift-reminders.yml` (needs repo secrets `APP_URL`, `CRON_SECRET`). (D-25)
- `.mcp.json` added for local tooling.

**Commits:** `c7fb262` added L1 to L2 emp visibility, all employees in emp tab · `4be71f6` move shift-reminders cron to GitHub Actions.

### 2026-12-15: platform plans, domain join, organization management, shift reminders, calendar switch

**Changed**
- **Calendar:** a Clerk 4xx from `getUserOauthAccessToken` now maps to `needs_permission` (the card offers Grant access instead of an endless Retry); org-wide `Organization.calendarEnabled` (migration `20261215000000_org_calendar_enabled`) with a Settings card and MCP `update_organization_settings.calendarEnabled`. (D-19)
- **Uploads:** banner limit 4 MB, shared `src/lib/upload-limits.ts`, client resize to ≤2400 px WebP/JPEG, readable 413/401/403/5xx messages. (D-24)
- **Platform plans** (migration `20261215120000_platform_subscriptions`): `src/lib/plans.ts`, `src/lib/subscription.ts`, `src/lib/platform-auth.ts`, `/platform` console and `/api/platform/*`, `PlanModuleGate` + per-section `layout.tsx` files that hide modules the plan lacks, `/membership-inactive`. `assertWithinEmployeeLimit` on employee create and member add (and on invitations from 2026-12-17). (D-22)
- **Join by email domain** (migration `20261215130000_org_email_domain`): `src/lib/domain-join.ts`, `/api/organization/domain`, `/api/organization/members/candidates`, `/select-org` activation; new brand assets in `public/brand/` and app icons. (D-23)
- **Organization management** page (`/organization-management`, `/api/organization/profile`: rename in Clerk first, then locally; prefix unchanged).
- **Shift reminders** job (`src/lib/jobs/shift-reminders.ts`, `/api/cron/shift-reminders`): 30 minutes before shift start and end, in-app + email.
- Naming and visibility touch-ups (`visibility.ts`, `permissions.ts`, org chart), design fixes on attendance/dashboard cards, data refresh on page change.

**Commits:** `6f847e8` · `0cfc539` · `4552ac0` · `ae67c9b` fixed many changes (plans/subscriptions) · `0ebb94d` fixed design and data refresh (domain join, brand) · `27fee47` fixed name · `8730ccc` fixed organizations · `e7bab67` fixed design card (shift reminders) · `e438ef8` fixed design.

### 2026-12-14: per-org email sender, MCP guide and `org.mcp`

**Changed**
- **Per-organization email sender (X5):** Settings → Email notifications (`email-setting.tsx`, permission `org.email`): Gmail (App Password), Resend, or any SMTP; `EmailSettings` table (migration `20261213010000_email_settings`), secret encrypted with `SECRETS_KEY` (`src/lib/secrets.ts`); `GET/PUT/DELETE /api/organization/email`, `POST /api/organization/email/test`; `notify()` uses the org sender, else the env default; delivery errors surface on Settings. (D-18)
- **MCP guide (X6):** the AI assistant card became a per-client connection guide placed after Email; new permission `org.mcp` enforced in `resolveMcpSession`. (D-21)
- `/api/mcp` logs why a token was rejected (reason and Clerk code, never the token).

**Commits:** `e9c4e45` added email sender tasks · `efdf5c8` add MCP connection guide, gated by `org.mcp` · `a7796e4` log why `/api/mcp` rejects a token.

**Follow-ups:** set `SECRETS_KEY` in `.env` and Vercel before saving a sender.

### 2026-12-13: L1 visibility, calendar, email channel, MCP server

**Changed**
- **L1 visibility (X3):** `src/lib/visibility.ts` applied to the org chart, directory, profile, photo and lookups; approver routing simplified to direct manager or HR (D-16, D-17); `/api/me` adds reporting manager, direct reports, location, join date; dashboard `ProfileCard`.
- **Calendar:** `Employee.calendarOptIn` (migration `20261213000000_calendar_opt_in`), `src/lib/calendar.ts`, `GET /api/calendar`, `PUT /api/calendar/preference`, dashboard `CalendarCard`.
- **Email (T9):** `src/lib/email/index.ts` (`EMAIL_PROVIDER=smtp|resend`), `templates.ts`, `npm run email:test`; `notify()` emails active, signed-up recipients via `after()`.
- **MCP server (X4):** `POST /api/mcp` (`mcp-handler`, Clerk OAuth, RFC 9728/8414 metadata under `/.well-known`), 24 setup tools and the `set_up_company` prompt; `runAsSession` and `sessionForMember` extracted in `authz.ts`. `POST /api/employees` duplicate email: 500 → 409 `EMAIL_TAKEN`. (D-20)

**Commits:** `950a48d` fixed mobile UI and other features.

**Verified:** full suite with DB 246/246 at the time (`TODO.md` progress log).

**Follow-ups:** enable Dynamic client registration in Clerk for MCP clients; custom Google OAuth credentials + Calendar API for the calendar scope.

### 2026-12-02: inline employee editing, APK link

**Changed:** `/employees/[id]` edits department, designation, location and reporting manager inline, and email in the Contact card. `PATCH /api/employees/[id]` rejects a reporting cycle (400 `REPORTING_CYCLE`) and a duplicate email (409 `EMAIL_TAKEN`). APK links read `NEXT_PUBLIC_ANDROID_APK_URL` (`src/lib/mobile-app.ts`) and are hidden while unset.

**Commits:** `bf4643c` added edit detail and logo (X2).

### 2026-11-26: HRMS gap closing (T1–T18, T20–T21, X1)

**Changed** (task-by-task detail in [`TODO.md`](./TODO.md), mobile impact in [`MOBILE-HANDOFF.md`](./MOBILE-HANDOFF.md) M0–M14):
- Gap analysis and plan written (`HRMS-GAP-ANALYSIS.md`, `TODO.md`).
- **Access roles** (migration `20261126000000_access_roles`), `/roles`, `PUT /api/employees/[id]/access-role`. (D-10)
- **Leave:** unpaid types skip balance checks; lazy prorated balances; computed carry-forward with cap (`LeaveType.maxCarryForward`); adjustment ledger and quota-change propagation; combined leave (`LeaveRequest.groupId`); preview with suggested split; return early / revoke (`/shorten`). (D-11)
- **Notifications:** `Notification` model, bell, events on every request/decision, daily approval digest. (D-12)
- **Approvals:** `resolveApprover`, re-routing on manager change/deactivation, escalation (later simplified by D-17).
- **Attendance:** shifts with late/early/OT/credit and `HALF_DAY`; time zone per org/location; week-off patterns incl. alternate Saturdays; auto-close and missing-attendance job; audited admin edit + CSV import (`AttendanceEdit`). (D-13, D-14)
- **Profile:** `EmployeeProfile` with per-section permissions. (D-15)
- Organization banner upload; phone input normalization.
- Migrations `20261126*` and `20261127000000`–`20261127090000`.

**Commits:** `2816a8f` added other HRMS stuff · `5d2ba20` HRMS gap work (T1–T18, T20–T21).

**Verified:** ~200 Vitest tests at the time; DB tests then ran against Neon.

### 2026-11-24/25: Clerk, multi-tenancy, employee codes, photos

**Changed**
- Next.js 16.4.2 → 16.4.6 (security advisory). Custom JWT auth replaced by Clerk; `/login` and `/api/auth/*` removed; `/sign-in`, `/sign-up`, `/no-access` added. (D-05)
- Multi-tenancy via Clerk Organizations, tenant-scoped Prisma client, `/select-org`, `/organization`, departments/designations APIs. (D-06)
- `POST /api/organization/members` adds an existing Clerk user to the org (no invite email on that instance).
- Auto employee codes (`Organization` table, `nextEmpCode()`). (D-08)
- Neon project config and employee photos on object storage. (D-09)
- `createRouteMatcher` dropped; resource-based auth. (D-07)
- Clock/date fixes; build fix; AI-tool skill folders (`.claude/skills`, `.windsurf/skills`) removed from the repo.

**Commits:** `8a7874b` · `8c22d4a` · `bbc61ca` · `c055b5f` · `799dc81` · `e496929` · `5769336` · `01dbd47` · `cd8623b` · `ba0d508` · `8b58450` (2026-11-25).

### 2026-10-17 to 2026-10-19: first build

**Changed**
- Create Next App scaffold, then the whole V1 (see [`CHECKPOINT.md`](../CHECKPOINT.md)): Prisma schema + seed, route handlers for employees, org chart, lookups, leave (types, balances, requests, approve/reject/cancel), holidays, attendance (check-in/out, month calendar, team report with CSV, regularizations), custom JWT auth (later replaced, D-05), UI for dashboard / employees / org chart / leave / attendance, OpenAPI contract and generated Postman collection, Vitest unit tests. (D-01–D-03)
- Check-in reworked into geofenced office vs remote sessions with remote-work requests (migrations `20261019044304_office_geofence_remote_work`, `20261019060000_attendance_sessions`). (D-04)

**Commits:** `9ad02f6` initial commit · `18317b9` added project · `02602b2` completed the website · `ee5fe80` updated check-in feature.

---

## 4. Open items

- **Roadmap:** T19 leave policy rules; T23–T28 offboarding, onboarding, documents, bulk import/export, reports, payroll export; F1 browser click-through; F2 mobile catch-up; F4 Expo push. See [`TODO.md`](./TODO.md).
- **Auth:** move `../mobile` to Better Auth, then remove the Clerk bridge and `@clerk/backend`; organization logo upload; leave organization.
- **MCP:** Whether `org.mcp` should be on by default for employees (needed for the self-service tools without a custom role).
- **Environment:** `CRON_SECRET` (Vercel + GitHub secrets), `SECRETS_KEY`, `PLATFORM_ADMIN_EMAILS`, `NEXT_PUBLIC_ANDROID_APK_URL`, Google OAuth client (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) for sign-in and Calendar.
- **Testing:** DB tests need a non-production `DATABASE_URL`; nothing from 2026-12-21 has been run against a database.

---

## 5. Commit ledger

Generated from `git log` by `scripts/devlog.mjs` (pre-commit hook / `npm run devlog`). Newest first; each entry is the subject, author and time (IST), the message body, and every file the commit added, modified, deleted or renamed (folders are summarized for commits touching more than 40 files).

<!-- COMMIT-LEDGER:START (generated by scripts/devlog.mjs; do not edit by hand) -->

_73 commits, last `df66c2e` on 2026-12-30._

### 2026-12-30

- **`df66c2e`** removed download app component _(bugholic, 15:02)_
  <details><summary>2 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `src/app/(app)/dashboard/page.tsx`

  </details>

- **`9a93ad2`** Added events page, Updated MCP settings, FIxed UI _(bugholic, 14:47)_
  <details><summary>46 files</summary>

  - `(root)`: 1 modified
  - `docs/`: 7 modified
  - `openapi/`: 1 modified
  - `prisma/`: 1 modified
  - `prisma/migrations/`: 1 added
  - `src/app/`: 6 renamed, 3 modified, 8 added
  - `src/components/`: 2 modified
  - `src/hooks/`: 1 added
  - `src/lib/`: 6 added, 9 modified

  </details>

### 2026-12-29

- **`146e974`** removed popup _(bugholic, 23:22)_
  <details><summary>6 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/plans/better-auth-cutover.md`
  - modified: `src/app/(app)/layout.tsx`
  - deleted: `src/components/app-download-prompt.tsx`

  </details>

- **`6d7ff1f`** fixxed app download popup _(bugholic, 00:16)_
  <details><summary>4 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - modified: `src/components/app-download-prompt.tsx`

  </details>

### 2026-12-28

- **`d6ace3f`** updated docs _(bugholic, 21:18)_
  <details><summary>3 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`

  </details>

- **`e9eab57`** fixed loading animation _(bugholic, 21:11)_
  <details><summary>13 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/layout.tsx`
  - modified: `src/app/globals.css`
  - modified: `src/app/loading.tsx`
  - added: `src/components/app-download-prompt.tsx`
  - added: `src/components/logo-loader.tsx`
  - modified: `src/components/logo-splash.tsx`
  - modified: `src/components/office-scene.tsx`
  - modified: `src/components/ui.tsx`
  - modified: `src/components/ui/sonner.tsx`

  </details>

- **`0e2d8db`** updated logo, fixed user routes added notification routes _(bugholic, 20:56)_
  <details><summary>40 files</summary>

  - modified: `docs/ARCHITECTURE.md`
  - modified: `docs/DEVLOG.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261228000000_push_devices/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `public/brand/dark-people-hub-logo.png`
  - added: `public/brand/dark-people-hub-logo.svg`
  - modified: `public/brand/icon-dark.png`
  - modified: `public/brand/icon-light.png`
  - modified: `public/brand/light-people-hub-logo.png`
  - added: `public/brand/light-people-hub-logo.svg`
  - modified: `public/brand/mark-dark.png`
  - added: `public/brand/mark-dark.svg`
  - modified: `public/brand/mark-light.png`
  - added: `public/brand/mark-light.svg`
  - modified: `public/brand/only_logo-dark.png`
  - modified: `public/brand/only_logo-light.png`
  - added: `src/app/api/me/push-devices/route.ts`
  - added: `src/app/api/mobile/version/route.ts`
  - modified: `src/app/apple-icon.png`
  - modified: `src/app/favicon.ico`
  - modified: `src/app/globals.css`
  - modified: `src/app/layout.tsx`
  - added: `src/components/inline-script.tsx`
  - added: `src/components/logo-splash.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/__tests__/activity-coverage.test.ts`
  - added: `src/lib/__tests__/mobile-release.test.ts`
  - modified: `src/lib/__tests__/notifications.test.ts`
  - added: `src/lib/__tests__/push.test.ts`
  - added: `src/lib/mobile-release.ts`
  - modified: `src/lib/notifications.ts`
  - modified: `src/lib/platform-organizations.ts`
  - added: `src/lib/push.ts`
  - modified: `src/lib/request-auth.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`0dab2a6`** fixed roles bug _(bugholic, 19:02)_
  > The manager role was needed to assign manully fixed.
  >
  > Now user get manager role as the user selected as reporting manager
  <details><summary>14 files</summary>

  - modified: `docs/ARCHITECTURE.md`
  - modified: `docs/DEVLOG.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/lib/__tests__/approvals.test.ts`
  - modified: `src/lib/__tests__/permissions.test.ts`
  - modified: `src/lib/access-roles.ts`
  - modified: `src/lib/approvals.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/leave.ts`
  - modified: `src/lib/permissions.ts`

  </details>

- **`82982ec`** fixed org dropdown section, FIxed the calendar of attendance _(bugholic, 11:01)_
  > fixed the upload button
  <details><summary>9 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/app/(app)/dashboard/policies-card.tsx`
  - modified: `src/app/(app)/employees/[id]/leave-balances.tsx`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/(app)/employees/[id]/profile-sections.tsx`
  - modified: `src/app/(app)/organization-management/org-profile-form.tsx`
  - modified: `src/components/nav-sidebar.tsx`

  </details>

### 2026-12-24

- **`8cdb6be`** added activity logs _(bugholic, 12:36)_
  <details><summary>81 files</summary>

  - `docs/`: 6 modified
  - `openapi/`: 1 modified
  - `postman/collections/`: 2 added
  - `prisma/`: 1 modified
  - `prisma/migrations/`: 1 added
  - `src/app/`: 3 added, 48 modified
  - `src/components/`: 1 modified
  - `src/lib/`: 6 added, 12 modified

  </details>

- **`31473fa`** fixed data caching for UX _(bugholic, 00:34)_
  <details><summary>24 files</summary>

  - modified: `docs/ARCHITECTURE.md`
  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `package-lock.json`
  - modified: `package.json`
  - added: `prisma/migrations/20261226030000_employee_tenant_indexes/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/app/api/attendance/report/route.ts`
  - added: `src/app/api/me/organizations/route.ts`
  - modified: `src/app/api/me/route.ts`
  - modified: `src/app/select-org/page.tsx`
  - added: `src/lib/__tests__/organization-choices.test.ts`
  - added: `src/lib/__tests__/request-memo.test.ts`
  - modified: `src/lib/access-roles.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/auth.ts`
  - modified: `src/lib/authz.ts`
  - added: `src/lib/organization-choices.ts`
  - modified: `src/lib/request-auth.ts`
  - added: `src/lib/request-memo.ts`
  - modified: `src/lib/timezone.ts`

  </details>

### 2026-12-23

- **`4d2ecc1`** added animations for loading _(bugholic, 23:43)_
  <details><summary>7 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/leave/page.tsx`
  - modified: `src/app/globals.css`
  - added: `src/app/loading.tsx`
  - modified: `src/components/office-scene.tsx`
  - modified: `src/components/ui.tsx`

  </details>

- **`c79a673`** fixed design _(bugholic, 23:37)_
  <details><summary>2 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `src/app/globals.css`

  </details>

- **`33dd4f4`** fixed platform delete restrictions _(bugholic, 23:27)_
  <details><summary>7 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `src/app/api/platform/plans/[id]/route.ts`
  - modified: `src/app/platform/platform-console.tsx`
  - modified: `src/lib/__tests__/platform-organizations.test.ts`
  - modified: `src/lib/platform-organizations.ts`

  </details>

- **`6607a7b`** Removed clerk related ode and added platform leverl code modifications _(bugholic, 23:05)_
  <details><summary>38 files</summary>

  - modified: `docs/ARCHITECTURE.md`
  - modified: `docs/DEVLOG.md`
  - modified: `docs/HRMS-GAP-ANALYSIS.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - modified: `docs/plans/better-auth-cutover.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `package.json`
  - modified: `prisma/schema.prisma`
  - modified: `prisma/seed.ts`
  - deleted: `scripts/import-clerk.ts`
  - modified: `src/app/api/organization/invitations/route.ts`
  - added: `src/app/api/platform/organizations/[organizationId]/admins/route.ts`
  - added: `src/app/api/platform/organizations/[organizationId]/route.ts`
  - modified: `src/app/api/platform/subscriptions/[organizationId]/route.ts`
  - modified: `src/app/api/roles/[id]/route.ts`
  - modified: `src/app/api/roles/route.ts`
  - modified: `src/app/platform/layout.tsx`
  - added: `src/app/platform/organization-dialogs.tsx`
  - modified: `src/app/platform/platform-console.tsx`
  - deleted: `src/lib/__tests__/clerk-import.test.ts`
  - modified: `src/lib/__tests__/notification-events.test.ts`
  - modified: `src/lib/__tests__/permissions.test.ts`
  - added: `src/lib/__tests__/platform-organizations.test.ts`
  - modified: `src/lib/approvals.ts`
  - modified: `src/lib/authz.ts`
  - deleted: `src/lib/clerk-import.ts`
  - modified: `src/lib/db.ts`
  - modified: `src/lib/email/auth.ts`
  - added: `src/lib/invitations.ts`
  - modified: `src/lib/jobs/approval-reminders.ts`
  - modified: `src/lib/notification-events.ts`
  - modified: `src/lib/org.ts`
  - modified: `src/lib/permissions.ts`
  - added: `src/lib/platform-organizations.ts`
  - modified: `src/lib/storage.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`dbc145d`** fixed _(bugholic, 22:38)_
  <details><summary>3 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `src/app/(app)/organization-management/org-profile-form.tsx`

  </details>

- **`ad5c32c`** Merge pull request #2 from bugholic/migrate-login _(Aayush Vishwakarma, 22:29, merge)_
  > Migrate login

- **`b03114a`** Merge branch 'main' into migrate-login _(Aayush Vishwakarma, 22:28, merge)_

- **`cea0424`** migratioon and docs _(bugholic, 22:27)_
  <details><summary>5 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/PROJECT.md`
  - modified: `docs/STAR.md`
  - added: `docs/plans/better-auth-cutover.md`
  - added: `prisma/migrations/20261226020000_auth_rls/migration.sql`

  </details>

- **`e7193c4`** migrated from clerk to betterauth _(bugholic, 19:03)_
  <details><summary>116 files</summary>

  - `(root)`: 2 modified
  - `docs/`: 3 added, 2 modified
  - `docs/plans/`: 1 added
  - `openapi/`: 1 modified
  - `prisma/`: 2 modified
  - `prisma/migrations/`: 2 added
  - `scripts/`: 1 added
  - `src/`: 1 deleted
  - `src/app/`: 15 added, 26 modified, 2 deleted
  - `src/components/`: 1 modified, 2 added
  - `src/lib/`: 42 modified, 12 added, 1 deleted

  </details>

### 2026-12-22

- **`1ff7a93`** Move About card to bottom of Organization management _(bugholic, 20:09)_
  > Why: The About section should appear after all organization settings.
  >
  > How: Passed the settings cards as children of OrgProfileForm and rendered them before the About card.
  <details><summary>3 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `src/app/(app)/organization-management/org-profile-form.tsx`
  - modified: `src/app/(app)/organization-management/page.tsx`

  </details>

- **`dcfd18b`** Split settings into Configure PeoplesHub and Organization management _(bugholic, 20:05)_
  > Why: The Structure & branding settings page and Organization management page overlapped and mixed app configuration with organization settings.
  >
  > How: Moved app-level cards (Google Calendar, email notifications, email events, AI assistant) to /configure-peopleshub; moved organization cards (banner, time zone, weekly off, year cycle, departments, designations) into /organization-management; updated nav, plan module, permission labels, and added a /settings redirect.
  <details><summary>20 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MCP.md`
  - modified: `next.config.ts`
  - renamed: `src/app/(app)/settings/ai-assistant.tsx` → `src/app/(app)/configure-peopleshub/ai-assistant.tsx`
  - renamed: `src/app/(app)/settings/calendar-setting.tsx` → `src/app/(app)/configure-peopleshub/calendar-setting.tsx`
  - renamed: `src/app/(app)/settings/email-events-setting.tsx` → `src/app/(app)/configure-peopleshub/email-events-setting.tsx`
  - renamed: `src/app/(app)/settings/email-setting.tsx` → `src/app/(app)/configure-peopleshub/email-setting.tsx`
  - renamed: `src/app/(app)/settings/layout.tsx` → `src/app/(app)/configure-peopleshub/layout.tsx`
  - added: `src/app/(app)/configure-peopleshub/page.tsx`
  - renamed: `src/app/(app)/settings/banner-upload.tsx` → `src/app/(app)/organization-management/banner-upload.tsx`
  - renamed: `src/app/(app)/settings/name-list.tsx` → `src/app/(app)/organization-management/name-list.tsx`
  - modified: `src/app/(app)/organization-management/page.tsx`
  - renamed: `src/app/(app)/settings/time-zone-setting.tsx` → `src/app/(app)/organization-management/time-zone-setting.tsx`
  - renamed: `src/app/(app)/settings/week-off-setting.tsx` → `src/app/(app)/organization-management/week-off-setting.tsx`
  - renamed: `src/app/(app)/settings/year-cycle-setting.tsx` → `src/app/(app)/organization-management/year-cycle-setting.tsx`
  - deleted: `src/app/(app)/settings/page.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/email/settings.ts`
  - modified: `src/lib/permissions.ts`
  - modified: `src/lib/plans.ts`

  </details>

- **`7c971d7`** Let org admins choose which actions send email _(bugholic, 19:39)_
  <details><summary>13 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261225010000_org_email_types/migration.sql`
  - modified: `prisma/schema.prisma`
  - added: `src/app/(app)/settings/email-events-setting.tsx`
  - modified: `src/app/(app)/settings/page.tsx`
  - added: `src/app/api/organization/email/types/route.ts`
  - modified: `src/lib/__tests__/email-settings.test.ts`
  - added: `src/lib/__tests__/notification-catalog.test.ts`
  - modified: `src/lib/email/settings.ts`
  - added: `src/lib/notification-catalog.ts`
  - modified: `src/lib/notifications.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`d7c2068`** Auto-logout sessions 6h after shift end from check-in location _(bugholic, 19:24)_
  > Why: employees who forget to check out stayed on the clock until the daily 16h auto-close; the team wants a 6-hour grace after shift end, a tagged record, and a check-out that uses the check-in location only.
  >
  > How: new autoLogoutAfterShift() job closes open sessions at shift end + 6h (copies check-in coordinates/mode, raises no remote request), sets AttendanceLog.autoLogout + autoClosed, notifies ATTENDANCE_AUTO_LOGGED_OUT; wired to every-5-min /api/cron/attendance-logout via GitHub Actions and the daily job; web monthly log shows Auto-logout; regularization/admin edit clear the tag; migration 20261225000000_attendance_auto_logout; OpenAPI + DEVLOG D-38 updated.
  <details><summary>16 files</summary>

  - added: `.github/workflows/attendance-auto-logout.yml`
  - modified: `docs/DEVLOG.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261225000000_attendance_auto_logout/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/attendance/page.tsx`
  - added: `src/app/api/cron/attendance-logout/route.ts`
  - modified: `src/lib/__tests__/attendance-jobs.test.ts`
  - added: `src/lib/__tests__/attendance-logout-route.test.ts`
  - modified: `src/lib/__tests__/punch.test.ts`
  - modified: `src/lib/attendance-admin.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/jobs/attendance.ts`
  - modified: `src/lib/jobs/daily.ts`
  - modified: `src/lib/notifications.ts`
  - modified: `src/lib/punch.ts`

  </details>

### 2026-12-21

- **`5be10e2`** updated remote request fix _(bugholic, 23:35)_
  <details><summary>5 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `prisma/schema.prisma`
  - modified: `src/lib/__tests__/attendance.test.ts`
  - modified: `src/lib/attendance.ts`

  </details>

- **`608e97b`** added policies section _(bugholic, 23:27)_
  <details><summary>17 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261224000000_policies/migration.sql`
  - added: `prisma/migrations/20261224010000_policy_pdfs/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/dashboard/mobile-home.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - added: `src/app/(app)/dashboard/policies-card.tsx`
  - added: `src/app/api/policies/[id]/pdf/route.ts`
  - added: `src/app/api/policies/[id]/route.ts`
  - added: `src/app/api/policies/route.ts`
  - modified: `src/lib/api-client.ts`
  - modified: `src/lib/permissions.ts`
  - added: `src/lib/policies.ts`
  - modified: `src/lib/storage.ts`
  - modified: `src/lib/upload-limits.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`ffe54e3`** Remove check-in/out from MCP; assistant self-service is leave only _(bugholic, 16:34)_
  > Why: an assistant can't supply a trustworthy device location. Tool
  > arguments come from the model, which has no GPS, and claude.ai calls
  > /api/mcp from Anthropic's servers, so an assistant punch could only be
  > an unverified REMOTE session or carry made-up office coordinates that
  > defeat the geofence. Punches stay in the web and mobile apps.
  >
  > How:
  > - src/lib/mcp/tools.ts: dropped check_in, check_out and
  >   get_my_attendance (and their route imports); leave tools unchanged
  >   (get_leave_balances, preview_leave, apply_leave,
  >   list_my_leave_requests, withdraw_leave).
  > - SERVER_INSTRUCTIONS: leave-only self-service; send people to the app
  >   to check in or out. Settings AI-assistant card says the same.
  > - Tests: mcp.test.ts self-service case is leave only; new
  >   mcp-route.test.ts case asserts no punch tools are registered.
  > - Docs: MCP.md, TODO.md (X13), DEVLOG.md (D-35 supersedes D-31).
  <details><summary>8 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MCP.md`
  - modified: `docs/TODO.md`
  - modified: `src/app/(app)/settings/ai-assistant.tsx`
  - modified: `src/lib/__tests__/mcp-route.test.ts`
  - modified: `src/lib/__tests__/mcp.test.ts`
  - modified: `src/lib/mcp/server.ts`
  - modified: `src/lib/mcp/tools.ts`

  </details>

- **`16d0c8b`** Merge pull request #1 from bugholic/docs/devlog _(Aayush Vishwakarma, 16:18, merge)_
  > Docs/devlog

- **`987f1c7`** added new roles configuration for connectors, _(bugholic, 16:14)_
  > So users can update the preconfigured roles.
  >
  > new roles can still created with the custom permissions
  <details><summary>17 files</summary>

  - modified: `docs/DEVLOG.md`
  - modified: `docs/MCP.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261223000000_role_defaults/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/roles/roles-manager.tsx`
  - added: `src/app/api/roles/defaults/route.ts`
  - modified: `src/app/api/roles/route.ts`
  - modified: `src/lib/__tests__/permissions.test.ts`
  - modified: `src/lib/access-roles.ts`
  - modified: `src/lib/approvals.ts`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/mcp/tools.ts`
  - modified: `src/lib/permissions.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`a897d11`** Add docs/DEVLOG.md: developer log with decisions, daily journal and commit ledger _(bugholic, 15:39)_
  > Why: decisions and the reasons behind them were spread across TODO.md,
  > CHECKPOINT.md, MCP.md and terse commit messages ("fixed design"), so a new
  > developer couldn't see why the code is shaped the way it is.
  >
  > How:
  > - docs/DEVLOG.md: project map, decision register (D-01..D-33, date, why,
  >   where in code), daily journal from 2026-10-17 to today (what changed,
  >   key files, commits, verification, follow-ups), open items, and a
  >   generated commit ledger (every commit's message and file changes).
  > - scripts/devlog.mjs regenerates the ledger between its markers from
  >   git log (--check for CI, --install-hooks for setup); commits that only
  >   touch DEVLOG.md are skipped.
  > - .githooks/pre-commit refreshes and stages the ledger on every commit
  >   (not staged when DEVLOG.md has unstaged hand edits); npm "prepare"
  >   sets core.hooksPath, "npm run devlog" runs it by hand.
  > - AGENTS.md and TODO.md tell contributors to add the day's journal entry.
  <details><summary>6 files</summary>

  - added: `.githooks/pre-commit`
  - modified: `AGENTS.md`
  - added: `docs/DEVLOG.md`
  - modified: `docs/TODO.md`
  - modified: `package.json`
  - added: `scripts/devlog.mjs`

  </details>

- **`7f51dda`** added mcp for employees _(bugholic, 15:32)_
  <details><summary>9 files</summary>

  - modified: `docs/MCP.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `src/app/(app)/settings/ai-assistant.tsx`
  - modified: `src/app/api/employees/[id]/route.ts`
  - modified: `src/lib/__tests__/mcp.test.ts`
  - modified: `src/lib/mcp/server.ts`
  - modified: `src/lib/mcp/tools.ts`

  </details>

- **`b6e5b67`** merged invite and add existing user into add a member card _(bugholic, 15:22)_
  <details><summary>1 file</summary>

  - modified: `src/app/(app)/organization/add-member.tsx`

  </details>

- **`5e0625a`** added Feature: _(bugholic, 15:09)_
  > To use month cycle customizable
  <details><summary>25 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261222000000_year_cycle/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/employees/[id]/leave-balances.tsx`
  - modified: `src/app/(app)/layout.tsx`
  - modified: `src/app/(app)/leave/page.tsx`
  - modified: `src/app/(app)/settings/page.tsx`
  - added: `src/app/(app)/settings/year-cycle-setting.tsx`
  - modified: `src/app/api/holidays/route.ts`
  - modified: `src/app/api/leave/balances/route.ts`
  - modified: `src/app/api/leave/requests/route.ts`
  - modified: `src/app/api/me/route.ts`
  - modified: `src/app/api/organization/route.ts`
  - added: `src/components/year-cycle-scope.tsx`
  - added: `src/lib/__tests__/year-cycle-leave.test.ts`
  - added: `src/lib/__tests__/year-cycle.test.ts`
  - modified: `src/lib/leave.ts`
  - modified: `src/lib/mcp/tools.ts`
  - modified: `src/lib/notification-events.ts`
  - modified: `src/lib/timezone.ts`
  - modified: `src/lib/validators.ts`
  - added: `src/lib/year-cycle.ts`

  </details>

- **`86da280`** fixed ui , added leaves MCP _(bugholic, 13:17)_
  <details><summary>8 files</summary>

  - modified: `docs/MCP.md`
  - added: `src/app/(app)/dashboard/mobile-home.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/__tests__/mcp.test.ts`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/mcp/tools.ts`
  - modified: `src/lib/session.ts`

  </details>

- **`3620f32`** fixed design _(bugholic, 12:06)_
  <details><summary>11 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261221000000_idempotent_requests/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/dashboard/profile-card.tsx`
  - added: `src/lib/__tests__/idempotency.test.ts`
  - modified: `src/lib/authz.ts`
  - added: `src/lib/idempotency.ts`
  - modified: `src/lib/jobs/daily.ts`

  </details>

### 2026-12-20

- **`71159c9`** fixed logout messages _(bugholic, 10:48)_
  <details><summary>9 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `src/app/api/attendance/check-out/route.ts`
  - modified: `src/components/ui.tsx`
  - modified: `src/lib/__tests__/attendance.test.ts`
  - added: `src/lib/__tests__/punch.test.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/punch.ts`

  </details>

### 2026-12-17

- **`7ad6982`** Merge feat/offline-punch-idempotency: client punch id + timestamp for offline sync _(bugholic, 01:02, merge)_

- **`8fc3d36`** Accept client punch id and timestamp on check-in/out for offline sync _(bugholic, 01:00)_
  > Adds checkInClientId/checkOutClientId (unique) to AttendanceSession so a
  > replayed punch is idempotent, and an optional occurredAt that is clamped
  > (no future beyond 5 min skew, max 48h old) and ordered against the day's
  > sessions. Requires migration 20261217000000_punch_client_ids.
  <details><summary>7 files</summary>

  - added: `prisma/migrations/20261217000000_punch_client_ids/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/api/attendance/check-in/route.ts`
  - modified: `src/app/api/attendance/check-out/route.ts`
  - modified: `src/lib/__tests__/attendance.test.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`14b41cd`** Added user invite and database migrated _(bugholic, 00:07)_
  <details><summary>21 files</summary>

  - modified: `package-lock.json`
  - modified: `package.json`
  - modified: `prisma.config.ts`
  - added: `prisma/migrations/20261216000000_session_location_flags/migration.sql`
  - added: `prisma/migrations/20261216010000_enable_rls/migration.sql`
  - modified: `prisma/schema.prisma`
  - added: `scripts/copy-storage-from-neon.ts`
  - added: `scripts/migrate-db-from-neon.ts`
  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/app/(app)/organization/add-member.tsx`
  - modified: `src/app/api/attendance/route.ts`
  - added: `src/app/api/organization/invitations/route.ts`
  - modified: `src/lib/__tests__/geo.test.ts`
  - modified: `src/lib/__tests__/storage.test.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/geo.ts`
  - modified: `src/lib/storage.ts`
  - added: `src/utils/supabase/client.ts`
  - added: `src/utils/supabase/middleware.ts`
  - added: `src/utils/supabase/server.ts`
  - modified: `vitest.config.ts`

  </details>

- **`57d5161`** added new database, Added user invite _(bugholic, 00:06)_
  <details><summary>1 file</summary>

  - deleted: `neon.ts`

  </details>

### 2026-12-16

- **`4be71f6`** Move shift-reminders cron to GitHub Actions (Vercel Hobby allows daily crons only) _(bugholic, 12:32)_
  <details><summary>2 files</summary>

  - added: `.github/workflows/shift-reminders.yml`
  - modified: `vercel.json`

  </details>

- **`c7fb262`** Added L1 to L2 Emp visibility, Added all employee in emp tab _(bugholic, 12:25)_
  <details><summary>9 files</summary>

  - added: `.mcp.json`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/employees/page.tsx`
  - modified: `src/app/api/attendance/department/route.ts`
  - added: `src/app/api/attendance/reports/route.ts`
  - modified: `src/app/api/employees/route.ts`
  - modified: `src/app/api/lookups/route.ts`
  - added: `src/lib/presence.ts`
  - modified: `src/lib/validators.ts`

  </details>

### 2026-12-15

- **`e438ef8`** fixed design _(bugholic, 19:07)_
  <details><summary>4 files</summary>

  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/api/locations/[id]/route.ts`
  - modified: `src/components/ui.tsx`

  </details>

- **`e7bab67`** fixed design card _(bugholic, 18:54)_
  <details><summary>8 files</summary>

  - modified: `openapi/peoplehub.yaml`
  - modified: `src/app/(app)/attendance/page.tsx`
  - added: `src/app/api/cron/shift-reminders/route.ts`
  - modified: `src/components/ui.tsx`
  - added: `src/lib/__tests__/shift-reminders.test.ts`
  - added: `src/lib/jobs/shift-reminders.ts`
  - modified: `src/lib/notifications.ts`
  - modified: `vercel.json`

  </details>

- **`8730ccc`** fixed organizations _(bugholic, 18:43)_
  <details><summary>9 files</summary>

  - added: `src/app/(app)/organization-management/layout.tsx`
  - added: `src/app/(app)/organization-management/org-profile-form.tsx`
  - added: `src/app/(app)/organization-management/page.tsx`
  - modified: `src/app/(app)/organization/[[...rest]]/page.tsx`
  - modified: `src/app/(app)/organization/add-member.tsx`
  - modified: `src/app/api/organization/members/route.ts`
  - added: `src/app/api/organization/profile/route.ts`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/validators.ts`

  </details>

- **`27fee47`** fixed name _(bugholic, 18:12)_
  <details><summary>11 files</summary>

  - modified: `CHECKPOINT.md`
  - modified: `docs/HRMS-GAP-ANALYSIS.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `postman/collections/PeopleHub/Employees/Flat list of active employees with their manager, for rendering.request.yaml`
  - modified: `src/app/(app)/org-chart/page.tsx`
  - modified: `src/app/globals.css`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/__tests__/visibility.test.ts`
  - modified: `src/lib/permissions.ts`
  - modified: `src/lib/plans.ts`
  - modified: `src/lib/visibility.ts`

  </details>

- **`0ebb94d`** fixed design and data refresh on page change _(bugholic, 18:08)_
  <details><summary>31 files</summary>

  - added: `prisma/migrations/20261215130000_org_email_domain/migration.sql`
  - modified: `prisma/schema.prisma`
  - added: `public/brand/dark-people-hub-logo.png`
  - added: `public/brand/icon-dark.png`
  - added: `public/brand/icon-light.png`
  - added: `public/brand/light-people-hub-logo.png`
  - added: `public/brand/mark-dark.png`
  - added: `public/brand/mark-light.png`
  - added: `public/brand/only_logo-dark.png`
  - added: `public/brand/only_logo-light.png`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/(app)/employees/page.tsx`
  - modified: `src/app/(app)/leave/page.tsx`
  - modified: `src/app/(app)/org-chart/page.tsx`
  - modified: `src/app/(app)/organization/add-member.tsx`
  - added: `src/app/api/organization/domain/route.ts`
  - added: `src/app/api/organization/members/candidates/route.ts`
  - added: `src/app/apple-icon.png`
  - modified: `src/app/auth-shell.tsx`
  - modified: `src/app/favicon.ico`
  - modified: `src/app/globals.css`
  - modified: `src/app/layout.tsx`
  - added: `src/app/select-org/activate-organization.tsx`
  - modified: `src/app/select-org/page.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - added: `src/lib/__tests__/domain-join.test.ts`
  - modified: `src/lib/api-client.ts`
  - added: `src/lib/domain-join.ts`
  - modified: `src/lib/plans.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`ae67c9b`** fixed many changes _(bugholic, 17:09)_
  <details><summary>37 files</summary>

  - added: `prisma/migrations/20261215120000_platform_subscriptions/migration.sql`
  - modified: `prisma/schema.prisma`
  - added: `src/app/(app)/attendance/layout.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - added: `src/app/(app)/employees/layout.tsx`
  - added: `src/app/(app)/leave/layout.tsx`
  - added: `src/app/(app)/org-chart/layout.tsx`
  - added: `src/app/(app)/organization/layout.tsx`
  - added: `src/app/(app)/roles/layout.tsx`
  - added: `src/app/(app)/settings/layout.tsx`
  - added: `src/app/api/attendance/department/route.ts`
  - modified: `src/app/api/employees/route.ts`
  - modified: `src/app/api/me/route.ts`
  - modified: `src/app/api/organization/members/route.ts`
  - added: `src/app/api/platform/overview/route.ts`
  - added: `src/app/api/platform/plans/[id]/route.ts`
  - added: `src/app/api/platform/plans/route.ts`
  - added: `src/app/api/platform/subscriptions/[organizationId]/route.ts`
  - added: `src/app/membership-inactive/page.tsx`
  - added: `src/app/platform/layout.tsx`
  - added: `src/app/platform/page.tsx`
  - added: `src/app/platform/platform-console.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - added: `src/components/plan-module-gate.tsx`
  - modified: `src/lib/__tests__/approvals.test.ts`
  - modified: `src/lib/__tests__/mcp.test.ts`
  - modified: `src/lib/__tests__/visibility.test.ts`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/db.ts`
  - modified: `src/lib/mcp/session.ts`
  - modified: `src/lib/org.ts`
  - added: `src/lib/plans.ts`
  - added: `src/lib/platform-auth.ts`
  - modified: `src/lib/provision.ts`
  - modified: `src/lib/session.ts`
  - added: `src/lib/subscription.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`4552ac0`** Add org-wide Google Calendar switch to Settings _(bugholic, 02:30)_
  > New Organization.calendarEnabled (default true, migration
  > 20261215000000_org_calendar_enabled), exposed on GET/PATCH /api/organization
  > and the update_organization_settings MCP tool. A CalendarSetting card on the
  > Settings page toggles it (org.structure).
  >
  > When off, calendarFeed() returns the new "disabled" status without calling
  > Clerk or Google, the dashboard hides the card and the "Show my calendar"
  > link, and PUT /api/calendar/preference records nothing. Each person's
  > Employee.calendarOptIn is kept for when it's turned back on.
  >
  > Tests for the disabled path and for Clerk 4xx -> needs_permission.
  <details><summary>14 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - added: `prisma/migrations/20261215000000_org_calendar_enabled/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/dashboard/calendar-card.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - added: `src/app/(app)/settings/calendar-setting.tsx`
  - modified: `src/app/(app)/settings/page.tsx`
  - modified: `src/app/api/calendar/preference/route.ts`
  - modified: `src/app/api/organization/route.ts`
  - modified: `src/lib/__tests__/calendar.test.ts`
  - modified: `src/lib/calendar-shared.ts`
  - modified: `src/lib/calendar.ts`
  - modified: `src/lib/mcp/tools.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`0cfc539`** Ask for Google access again when Clerk can't return a calendar token _(bugholic, 02:24)_
  > calendarFeed() turned every thrown error into status "error", so a 4xx
  > ClerkAPIResponseError from getUserOauthAccessToken (expired/revoked grant,
  > missing refresh token) left the card on a Retry button that could never
  > succeed. Map Clerk 4xx to needs_permission so the card offers Grant access
  > (reauthorize), log the Clerk error codes, and show feed.message there.
  <details><summary>2 files</summary>

  - modified: `src/app/(app)/dashboard/calendar-card.tsx`
  - modified: `src/lib/calendar.ts`

  </details>

- **`6f847e8`** Fix banner upload 413s and show clear upload errors _(bugholic, 02:17)_
  > Vercel rejects function bodies over 4.5 MB with a plain-text 413 before
  > the route runs, but MAX_BANNER_BYTES allowed 5 MB, so 4.5-5 MB files
  > failed with only "Upload failed (413)".
  >
  > - Lower MAX_BANNER_BYTES to 4 MB; move limits to src/lib/upload-limits.ts
  >   so the client and the route share them
  > - Resize/re-encode the banner in the browser (max 2400 px wide, WebP with
  >   JPEG fallback) before upload when it's over the limit or too wide
  > - Validate type and size client-side; map non-JSON 413/401/403/5xx
  >   responses and network failures to readable messages
  > - Show "JPEG, PNG or WebP · max 4 MB" next to the upload button
  <details><summary>5 files</summary>

  - modified: `src/app/(app)/settings/banner-upload.tsx`
  - modified: `src/app/api/organization/banner/route.ts`
  - added: `src/lib/shrink-image.ts`
  - modified: `src/lib/storage.ts`
  - added: `src/lib/upload-limits.ts`

  </details>

### 2026-12-14

- **`a7796e4`** Log why /api/mcp rejects a token _(bugholic, 13:30)_
  > clerkInstrumentHandler onAuthFailure now logs the failure reason and
  > Clerk's verification code/message (never the token) for every refused
  > request except the client's first unauthenticated one, so a failed
  > connector sign-in can be diagnosed from the Vercel logs.
  <details><summary>1 file</summary>

  - modified: `src/app/api/mcp/route.ts`

  </details>

- **`efdf5c8`** Add MCP connection guide to Settings, gated by org.mcp permission _(bugholic, 13:11)_
  > - Settings: AI assistant connection card moved next to Email notifications
  >   and expanded into a per-client guide (Claude, Claude Code, ChatGPT,
  >   Cursor, VS Code, other), with access notes and troubleshooting.
  > - New permission org.mcp ("Connect AI assistants (MCP)"), editable in
  >   Roles & permissions; admins always hold it.
  > - resolveMcpSession refuses callers without org.mcp, so the permission
  >   is enforced on /api/mcp, not just the UI.
  > - Tests and docs (MCP.md, TODO.md X6, MOBILE-HANDOFF.md) updated.
  <details><summary>8 files</summary>

  - modified: `docs/MCP.md`
  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `src/app/(app)/settings/ai-assistant.tsx`
  - modified: `src/app/(app)/settings/page.tsx`
  - modified: `src/lib/__tests__/mcp.test.ts`
  - modified: `src/lib/mcp/session.ts`
  - modified: `src/lib/permissions.ts`

  </details>

- **`e9c4e45`** added email sender tasks _(bugholic, 12:50)_
  <details><summary>18 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261213010000_email_settings/migration.sql`
  - modified: `prisma/schema.prisma`
  - added: `src/app/(app)/settings/email-setting.tsx`
  - modified: `src/app/(app)/settings/page.tsx`
  - added: `src/app/api/organization/email/route.ts`
  - added: `src/app/api/organization/email/test/route.ts`
  - added: `src/lib/__tests__/email-settings.test.ts`
  - modified: `src/lib/__tests__/email.test.ts`
  - added: `src/lib/__tests__/secrets.test.ts`
  - modified: `src/lib/email/index.ts`
  - added: `src/lib/email/settings.ts`
  - modified: `src/lib/notifications.ts`
  - modified: `src/lib/permissions.ts`
  - added: `src/lib/secrets.ts`
  - modified: `src/lib/validators.ts`

  </details>

### 2026-12-13

- **`950a48d`** fixed mobile UI nd other features _(bugholic, 18:48)_
  <details><summary>50 files</summary>

  - `(root)`: 2 modified
  - `docs/`: 1 added, 2 modified
  - `openapi/`: 1 modified
  - `prisma/`: 1 modified
  - `prisma/migrations/`: 1 added
  - `scripts/`: 1 added
  - `src/app/`: 8 added, 11 modified
  - `src/lib/`: 7 modified, 15 added

  </details>

### 2026-12-02

- **`bf4643c`** Added edit detail and logo _(bugholic, 18:45)_
  <details><summary>8 files</summary>

  - modified: `docs/MOBILE-HANDOFF.md`
  - modified: `docs/TODO.md`
  - modified: `openapi/peoplehub.yaml`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/api/employees/[id]/route.ts`
  - modified: `src/components/nav-sidebar.tsx`
  - added: `src/lib/mobile-app.ts`

  </details>

### 2026-11-26

- **`5d2ba20`** HRMS gap work: leave, attendance, notifications, profile (T1-T18, T20-T21) _(bugholic, 18:03)_
  > - Leave: balance adjustments, combined/grouped requests, preview, return-early/revoke, approvals + reminders
  > - Attendance: shifts, time zones, custom week-off, auto-close/missing-attendance jobs, admin edit + CSV import
  > - Notifications: in-app bell, events, daily cron (vercel.json)
  > - Employee: extended profile with per-section permissions (view/edit_sensitive)
  > - Migrations 20261127000000..090000, OpenAPI spec, docs/TODO.md, docs/MOBILE-HANDOFF.md
  > - Vitest suites for each feature (200 tests)
  <details><summary>149 files</summary>

  - `(root)`: 2 added, 3 modified
  - `docs/`: 1 added, 1 modified
  - `openapi/`: 1 modified
  - `prisma/`: 1 modified
  - `prisma/migrations/`: 10 added
  - `src/app/`: 18 added, 34 modified
  - `src/components/`: 33 added, 3 modified
  - `src/hooks/`: 2 added
  - `src/lib/`: 27 added, 13 modified

  </details>

- **`2816a8f`** added other HRMS stuff _(bugholic, 03:02)_
  <details><summary>73 files</summary>

  - `docs/`: 2 added
  - `openapi/`: 1 modified
  - `prisma/`: 1 modified
  - `prisma/migrations/`: 3 added
  - `src/app/`: 39 modified, 8 added
  - `src/components/`: 2 added, 2 modified
  - `src/lib/`: 6 added, 9 modified

  </details>

### 2026-11-25

- **`8b58450`** deleted claude files _(bugholic, 10:51)_
  <details><summary>72 files</summary>

  - `.windsurf/skills/`: 71 deleted
  - `src/`: 1 modified

  </details>

### 2026-11-24

- **`ba0d508`** fixed build _(bugholic, 15:35)_
  <details><summary>72 files</summary>

  - `.claude/skills/`: 71 deleted
  - `(root)`: 1 modified

  </details>

- **`cd8623b`** fixed clock _(bugholic, 02:02)_
  <details><summary>5 files</summary>

  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/no-access/page.tsx`
  - modified: `src/app/select-org/page.tsx`
  - modified: `src/lib/__tests__/dates.test.ts`
  - modified: `src/lib/dates.ts`

  </details>

- **`01dbd47`** Drop deprecated createRouteMatcher; resource-based auth _(bugholic, 01:52)_
  > Why: Clerk deprecates createRouteMatcher (path-matching auth in middleware can
  > diverge from how Next routes requests). Warnings appeared on every dev start.
  >
  > How: proxy.ts now only runs clerkMiddleware() so auth() works. Authorization
  > stays with each resource: requirePageSession in (app)/layout and the admin
  > pages, requireSession in every API route, and the tenant-scoped db client that
  > refuses to run without an active org. /select-org and /no-access now check for
  > a signed-in user themselves (previously covered by auth.protect in the proxy).
  <details><summary>3 files</summary>

  - modified: `src/app/no-access/page.tsx`
  - modified: `src/app/select-org/page.tsx`
  - modified: `src/proxy.ts`

  </details>

- **`5769336`** Employee profile photos on Neon Object Storage _(bugholic, 01:49)_
  > Why: wire the Object Storage service (bucket "assets" in neon.ts) into the app;
  > Employee.photoUrl existed but nothing populated it.
  >
  > How: storage.ts wraps @aws-sdk/client-s3 (path-style; creds/endpoint from the
  > AWS_* vars `neon deploy` writes). Objects live under
  > orgs/&lt;orgId>/employees/&lt;employeeId>/photo in the private bucket. The
  > /api/employees/[id]/photo route (PUT/GET/DELETE) enforces self-or-admin for
  > writes and tenant scoping for reads, sniffs magic bytes (JPEG/PNG/WebP only,
  > never trusts Content-Type), caps files at 2 MB and streams reads with nosniff.
  > photoUrl stores the route URL with ?v=&lt;ts> for cache busting. Avatar renders
  > the photo; profile page gets Add/Change/Remove controls.
  >
  > Tests: sniffing, a real-bucket round trip, and route tests (upload, bytes
  > round trip, type/size rejection, permissions, cross-org isolation, delete)
  > against Neon Postgres + Object Storage. 60 passing.
  <details><summary>10 files</summary>

  - modified: `package-lock.json`
  - modified: `package.json`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/(app)/employees/page.tsx`
  - modified: `src/app/(app)/org-chart/page.tsx`
  - added: `src/app/api/employees/[id]/photo/route.ts`
  - modified: `src/components/ui.tsx`
  - added: `src/lib/__tests__/photo-route.test.ts`
  - added: `src/lib/__tests__/storage.test.ts`
  - added: `src/lib/storage.ts`

  </details>

- **`e496929`** Add Neon project config (neon.ts) and @neon packages _(bugholic, 01:44)_
  > Why: set the app up on Neon (project hidden-lake-02058543, branch production).
  >
  > How: `neon init` added neon.ts (private "assets" bucket), @neon/config and
  > @neon/env, and ignores the local .neon link. Postgres is reached through
  > DATABASE_URL via the existing Prisma 7 + pg adapter (Node runtime, pooled
  > endpoint); no driver change. The 5 Prisma migrations were applied with
  > `prisma migrate deploy`. `neon deploy` (bucket) is pending `neon login`.
  <details><summary>4 files</summary>

  - modified: `.gitignore`
  - added: `neon.ts`
  - modified: `package-lock.json`
  - modified: `package.json`

  </details>

- **`799dc81`** Auto-generate employee codes: first two letters of org + serial _(bugholic, 01:33)_
  > Why: employee codes were typed by hand (or EMP### in provisioning); each
  > organization should get its own predictable sequence, e.g. AC001.
  >
  > How: new Organization table (Clerk org id, name, empPrefix, empSerial).
  > nextEmpCode() registers the org on first use (prefix from its Clerk name,
  > fixed thereafter so renames don't change codes) and takes the next serial via
  > an atomic increment. Used by provisionEmployee and POST /api/employees; the
  > empCode field is gone from the create schema and the add-employee form. Seed
  > uses SEED_ORG_NAME and sets the counter. Tenant client refuses the
  > Organization model (use dbUnscoped).
  <details><summary>13 files</summary>

  - added: `prisma/migrations/20261124020000_organization_emp_serial/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `prisma/seed.ts`
  - modified: `src/app/(app)/employees/new/page.tsx`
  - modified: `src/app/api/employees/route.ts`
  - added: `src/lib/__tests__/emp-code-counter.test.ts`
  - added: `src/lib/__tests__/emp-code.test.ts`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/db.ts`
  - added: `src/lib/emp-code.ts`
  - added: `src/lib/org.ts`
  - modified: `src/lib/provision.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`c055b5f`** Add "Add existing user" to organization admin page _(bugholic, 01:30)_
  > Why: the Clerk instance doesn't support email invitations, so admins need a
  > way to add people who already have an account without sending an email.
  >
  > How: POST /api/organization/members (ADMIN only) looks the Clerk user up by
  > email and calls organizations.createOrganizationMembership with the chosen
  > role (org:admin / org:manager / org:member), mapping Clerk errors to 4xx. The
  > form lives on /organization above OrganizationProfile. The Employee record is
  > still created/linked on the person's first visit.
  <details><summary>4 files</summary>

  - modified: `src/app/(app)/organization/[[...rest]]/page.tsx`
  - added: `src/app/(app)/organization/add-member.tsx`
  - added: `src/app/api/organization/members/route.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`bbc61ca`** Multi-tenant organizations via Clerk Organizations _(bugholic, 01:14)_
  > Why: let separate companies use PeopleHub with fully isolated data, each
  > managing its own departments, designations, locations and people. Roles come
  > from Clerk org roles; existing local data was wiped (dev DB reset).
  >
  > How:
  > - Schema: organizationId (Clerk org id) on every tenant table, per-org
  >   uniques, User/passwordHash dropped, Employee.clerkUserId added. Migration
  >   20261124010000_multi_tenant_clerk.
  > - db.ts: tenant-scoped Prisma client extension reads the active org from
  >   Clerk auth() and ANDs it into every read/update/delete and stamps it on
  >   every create/upsert; no active org fails closed. dbUnscoped is for
  >   seed/maintenance only.
  > - authz.ts: session = Clerk user + active org + Employee row; role from
  >   orgRole (org:admin->ADMIN, org:manager->MANAGER). First visit provisions
  >   the Employee (link by verified email, or create + leave balances) and
  >   seeds default leave types for a new org (provision.ts).
  > - refs.ts validates caller-supplied FKs against the org.
  > - New: /select-org, /organization (OrganizationProfile), /settings, and
  >   departments/designations APIs. Sidebar gets OrganizationSwitcher.
  > - Clerk UI themed from the app's CSS tokens (clerk-appearance.ts).
  > - Removed jose/bcryptjs; seed is org-aware (SEED_ORG_ID).
  > - Tests: real-DB tenant isolation suite (45 passing).
  <details><summary>30 files</summary>

  - modified: `package-lock.json`
  - modified: `package.json`
  - added: `prisma/migrations/20261124010000_multi_tenant_clerk/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `prisma/seed.ts`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/(app)/employees/new/page.tsx`
  - added: `src/app/(app)/organization/[[...rest]]/page.tsx`
  - added: `src/app/(app)/settings/name-list.tsx`
  - added: `src/app/(app)/settings/page.tsx`
  - added: `src/app/api/departments/[id]/route.ts`
  - added: `src/app/api/departments/route.ts`
  - added: `src/app/api/designations/[id]/route.ts`
  - added: `src/app/api/designations/route.ts`
  - modified: `src/app/api/employees/[id]/route.ts`
  - modified: `src/app/api/employees/route.ts`
  - modified: `src/app/api/holidays/route.ts`
  - modified: `src/app/layout.tsx`
  - added: `src/app/select-org/page.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - added: `src/lib/__tests__/tenant-scope.test.ts`
  - modified: `src/lib/attendance.ts`
  - modified: `src/lib/authz.ts`
  - added: `src/lib/clerk-appearance.ts`
  - modified: `src/lib/db.ts`
  - modified: `src/lib/locations.ts`
  - added: `src/lib/provision.ts`
  - added: `src/lib/refs.ts`
  - modified: `src/lib/session.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`8c22d4a`** Replace custom JWT auth with Clerk _(bugholic, 00:52)_
  > Why: move authentication to Clerk instead of the hand-rolled jose/bcrypt
  > session cookie. Users start fresh in Clerk (no hash import).
  >
  > How: @clerk/nextjs; proxy.ts is now clerkMiddleware (pages protected,
  > /api answers 401 itself). authz.ts keeps getSession/requirePageSession/
  > requireSession but resolves the Clerk user to a local User+Employee by
  > verified primary email (React cache() per request), so roles and the
  > Session shape are unchanged for the ~30 callers. Added /sign-in, /sign-up
  > and /no-access pages; removed /login and /api/auth/*; sidebar signs out via
  > useClerk. session.ts is now types only.
  <details><summary>14 files</summary>

  - modified: `package-lock.json`
  - modified: `package.json`
  - deleted: `src/app/api/auth/login/route.ts`
  - deleted: `src/app/api/auth/logout/route.ts`
  - added: `src/app/auth-shell.tsx`
  - modified: `src/app/layout.tsx`
  - deleted: `src/app/login/page.tsx`
  - added: `src/app/no-access/page.tsx`
  - added: `src/app/sign-in/[[...sign-in]]/page.tsx`
  - added: `src/app/sign-up/[[...sign-up]]/page.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/lib/authz.ts`
  - modified: `src/lib/session.ts`
  - modified: `src/proxy.ts`

  </details>

- **`8a7874b`** Upgrade Next.js 16.4.2 -> 16.4.6 (security advisory) _(bugholic, 00:36)_
  > Why: 16.4.2 is affected by a published security advisory; 16.4.6 is the
  > patched same-major release, so no codemod or migration guide applies.
  >
  > How: pinned next to 16.4.6 in package.json/package-lock.json and set
  > experimental.agentUpgrade = "security" in next.config.ts. Verified with
  > tsc, vitest (39 passing) and next build.
  <details><summary>3 files</summary>

  - modified: `next.config.ts`
  - modified: `package-lock.json`
  - modified: `package.json`

  </details>

### 2026-10-19

- **`ee5fe80`** updated check in feature _(bugholic, 11:30)_
  <details><summary>32 files</summary>

  - modified: `openapi/peoplehub.yaml`
  - added: `prisma/migrations/20261019044304_office_geofence_remote_work/migration.sql`
  - added: `prisma/migrations/20261019060000_attendance_sessions/migration.sql`
  - modified: `prisma/schema.prisma`
  - modified: `src/app/(app)/attendance/page.tsx`
  - modified: `src/app/(app)/dashboard/page.tsx`
  - modified: `src/app/(app)/employees/[id]/page.tsx`
  - modified: `src/app/(app)/employees/new/page.tsx`
  - modified: `src/app/(app)/employees/page.tsx`
  - modified: `src/app/(app)/layout.tsx`
  - modified: `src/app/(app)/leave/page.tsx`
  - modified: `src/app/(app)/org-chart/page.tsx`
  - modified: `src/app/api/attendance/check-in/route.ts`
  - modified: `src/app/api/attendance/check-out/route.ts`
  - added: `src/app/api/attendance/remote-requests/[id]/approve/route.ts`
  - added: `src/app/api/attendance/remote-requests/[id]/reject/route.ts`
  - added: `src/app/api/attendance/remote-requests/route.ts`
  - added: `src/app/api/locations/[id]/route.ts`
  - added: `src/app/api/locations/route.ts`
  - modified: `src/app/globals.css`
  - modified: `src/app/layout.tsx`
  - modified: `src/app/login/page.tsx`
  - added: `src/components/icons.tsx`
  - modified: `src/components/nav-sidebar.tsx`
  - modified: `src/components/ui.tsx`
  - modified: `src/lib/__tests__/attendance.test.ts`
  - added: `src/lib/__tests__/geo.test.ts`
  - modified: `src/lib/attendance.ts`
  - added: `src/lib/geo.ts`
  - added: `src/lib/locations.ts`
  - added: `src/lib/punch.ts`
  - modified: `src/lib/validators.ts`

  </details>

- **`02602b2`** completed the website _(bugholic, 09:51)_
  <details><summary>156 files</summary>

  - `.postman/`: 1 added
  - `(root)`: 4 modified, 1 added
  - `openapi/`: 1 added
  - `postman/collections/`: 106 added
  - `postman/environments/`: 1 added
  - `prisma/`: 1 added
  - `src/`: 1 added
  - `src/app/`: 31 added, 2 modified
  - `src/components/`: 2 added
  - `src/lib/`: 4 added, 1 modified

  </details>

### 2026-10-18

- **`18317b9`** added project _(bugholic, 21:13)_
  <details><summary>231 files</summary>

  - `.agents/skills/`: 71 added
  - `.claude/skills/`: 71 added
  - `.windsurf/skills/`: 71 added
  - `(root)`: 3 modified, 4 added
  - `prisma/`: 1 added
  - `prisma/migrations/`: 2 added
  - `src/lib/`: 8 added

  </details>

### 2026-10-17

- **`9ad02f6`** Initial commit from Create Next App _(bugholic, 05:07)_
  <details><summary>17 files</summary>

  - added: `.gitignore`
  - added: `AGENTS.md`
  - added: `README.md`
  - added: `eslint.config.mjs`
  - added: `next.config.ts`
  - added: `package-lock.json`
  - added: `package.json`
  - added: `public/file.svg`
  - added: `public/globe.svg`
  - added: `public/next.svg`
  - added: `public/vercel.svg`
  - added: `public/window.svg`
  - added: `src/app/favicon.ico`
  - added: `src/app/globals.css`
  - added: `src/app/layout.tsx`
  - added: `src/app/page.tsx`
  - added: `tsconfig.json`

  </details>

<!-- COMMIT-LEDGER:END -->
