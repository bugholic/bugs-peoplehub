# PeopleHub

Multi-tenant HRMS: employee directory, attendance, leave, holidays, events (birthdays, work anniversaries, tagged announcements), notifications, roles, an activity log for organization admins, platform plans and an MCP server. History and reasoning live in [`DEVLOG.md`](./DEVLOG.md); structure in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Setup

1. `npm install`
2. Create `.env` with the variables below. For a local database, put `DATABASE_URL` and `DIRECT_URL` in `.env.local` (it overrides `.env`) and run Postgres in Podman:
   `podman run -d --name peoplehub-db -e POSTGRES_USER=peoplehub -e POSTGRES_PASSWORD=peoplehub -e POSTGRES_DB=peoplehub -p 127.0.0.1:5434:5432 -v peoplehub-data:/var/lib/postgresql/data docker.io/library/postgres:16` (later: `podman start peoplehub-db`)
   For local mail: `podman run -d --name peoplehub-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 docker.io/axllent/mailpit --smtp-auth-accept-any --smtp-auth-allow-insecure`, then `EMAIL_PROVIDER=smtp`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_SECURE=false` (any user/password) in `.env.local`; read mail at http://localhost:8025. `BETTER_AUTH_URL` must match the port `npm run dev` uses.
3. `npx prisma migrate deploy`
4. `npm run dev` → http://localhost:3000

## Commands

| Command | Does |
|---|---|
| `npm run dev` / `build` / `start` | Develop, build, serve |
| `npm test` | Vitest. DB tests run only when `DATABASE_URL` is set and create throwaway rows: never point it at production |
| `npm run lint`, `npx tsc --noEmit` | Static checks |
| `npm run db:seed` | Demo data |
| `npm run email:test -- you@example.com` | Check mail settings |

## Environment variables (names only)

- Database: `DATABASE_URL`, `DIRECT_URL`
- Auth: `BETTER_AUTH_URL` (public origin), `BETTER_AUTH_SECRET` (falls back to `SESSION_SECRET`), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (fall back to `CLIENT_ID`, `CLIENT_SECRET`), `AUTH_ALLOW_NEW_USERS`, `AUTH_ALLOW_ORG_CREATION`, `MCP_RESOURCE_URL`
- Mobile bridge: `CLERK_SECRET_KEY`, `CLERK_JWT_KEY`, `CLERK_AUTHORIZED_PARTIES`
- Email: `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`, `SECRETS_KEY`
- Jobs and platform: `CRON_SECRET`, `PLATFORM_ADMIN_EMAILS`
- Storage: `SUPABASE_*`, `STORAGE_REGION`
- Mobile: `NEXT_PUBLIC_ANDROID_APK_URL` (download link; `version.json` is read from the same folder), `MOBILE_MIN_VERSION` (optional, e.g. `1.0.7`: older apps must update), `EXPO_ACCESS_TOKEN` (optional, only with Expo's enhanced push security)

## Changelog

- 2027-01-02: A phone gets push notifications from every organization of its login (apply migration `20270102000000_push_device_per_employee` before deploying). New announcements notify everyone except the author (`ANNOUNCEMENT_POSTED`).
- 2026-12-30: "Combine leave types" is always on the leave form, so one request can mix types (e.g. work from home and casual leave) even when one balance covers the dates. The split is kept when the dates change.
- 2026-12-30: The web Events page is a single social-style feed instead of grouped cards; posts are edited in place and tags are managed in a dialog.
- 2026-12-30: Applied migration `20261230000000_events` to production after clearing its failed record (`P3009`) with `prisma migrate resolve --rolled-back`.
- 2026-12-30: Fixed and made the Events migration idempotent (`20261230000000_events`): added `Organization.eventTagsSeeded` before seeding default tags and guarded tables/indexes/constraints/seed rows, so retrying after the Prisma 7.4+ partial-apply failure completes cleanly.
- 2026-12-30: Web sidebar no longer pins the PeopleHub logo above the organization switcher; the expanded sidebar starts with the organization and the logo mark remains only in the collapsed rail. The logo wordmark and opening splash now read PeopleHub.
- 2026-12-30: Events page (`/events`, `GET/POST /api/events`, `PATCH/DELETE /api/events/[id]`, tag CRUD under `/api/events/tags`): computed birthdays/work anniversaries, announcements that require a tag (new `events.post` permission), editable default/custom tags with in-use protection, and a daily `EVENT_REMINDER` digest to `events.post` holders. Adds `EventTag`, `Announcement`, `Organization.eventTagsSeeded` (apply migration `20261230000000_events`). Dashboard Team now sits directly under the punch card and includes the direct manager; web punch cards show a green Office chip from live browser geofencing (`useLiveWorkMode`).
- 2026-12-30: Renamed the brand from PeoplesHub to PeopleHub everywhere. The settings route moved from `/configure-peopleshub` to `/configure-peoplehub`, and `next.config.ts` redirects the old path.
- 2026-12-29: Removed the app download prompt (`AppDownloadPrompt`). The sidebar link and dashboard card still offer the Android app.
- 2026-12-29: The app download prompt (`AppDownloadPrompt`) shows only on Android, no longer on laptops.
- 2026-12-28: Signed-in pages offer the Android app in a dialog once per tab session, while a release is published.
- 2026-12-28: Every loader in the web app is now the PeopleHub logo drawing itself (`src/components/logo-loader.tsx`), replacing the ring/dot spinner and the "Setting up your desk" screen.
- 2026-12-28: Opening animation: the logo draws itself when the app is opened, once per browser tab session (`src/components/logo-splash.tsx`); skipped with reduced motion.
- 2026-12-28: New logo: one unbroken ribbon forming three people arm in arm, in one flat blue, replacing the mark with antennae. SVG masters in `public/brand/` (`mark-*.svg`, `*-people-hub-logo.svg`); all PNGs, `favicon.ico` and `apple-icon.png` redrawn.
- 2026-12-28: Anyone selected as a reporting manager can approve their direct reports' leave and attendance corrections and see the team report, whatever their role.
- 2026-12-28: Push notifications to the mobile app from `notify()` (`src/lib/push.ts`, `POST /api/me/push-devices`; apply migration `20261228000000_push_devices`) and `GET /api/mobile/version` for its in-app updater.
- 2026-12-28: Attendance → Regularizations opens on "My team" for approvers.
- 2026-12-28: The sidebar always shows the organization name; it is a dropdown only for users who belong to two or more organizations.
- 2026-12-24: Activity log at `/activity` (`GET /api/activity`) for organization admins: who did what, with before and after values (apply migration `20261227000000_activity_log`).
- 2026-12-24: Employee detail cards stack until `xl`; the policy upload button lost its plus icon; the attendance month table ends at today (no upcoming days); flexible shifts show as `Flexible · start–end`.
- 2026-12-24: API requests now memoise identity, session resolution and organization settings per request (`AsyncLocalStorage`); attendance team report batches its queries; added composite `Employee` indexes (apply migration `20261226030000_employee_tenant_indexes` with `npx prisma migrate deploy`).
- 2026-12-23: Platform console refuses to delete active plans and organizations with an active subscription; deactivate first.
- 2026-12-23: Removed the Clerk import script (`npm run auth:import`); the production import is done.
- 2026-12-23: Removed outdated Clerk wording from the web code, schema comments, seed messages and docs.
- 2026-12-23: Platform console can delete an organization (typed-name confirmation) and assign, invite or remove its admins.
- 2026-12-23: Fixed the production build after the Better Auth merge (`OrgProfileForm` lost its `children` prop).
- 2026-12-23: Row level security on the Better Auth tables; added the cutover runbook `docs/plans/better-auth-cutover.md`.
- 2026-12-23: Signed-out pages have a centred panel with animated commuters; the dashboard check-in card shows a desk that fills on check-in.
- 2026-12-23: On desktop the check-in desk sits between the clock and the timer ring.
- 2026-12-23: Larger check-in desk, placed beside the clock.
- 2026-12-23: Bigger commuters and buildings on the signed-out pages, scaling with window height.
- 2026-12-23: Sign-in card: new heading, employee avatar and a Google icon on the Google button.
- 2026-12-23: Password link reworded to "Reset or create your password".
- 2026-12-23: Check-in card: the circular timer was replaced by the timer on the desk monitor; the desk keeps one size across check-in and check-out.
- 2026-12-23: `npm run db:seed` now reads `.env.local` before `.env`; added a local mail catcher to the setup.
- 2026-12-23: `Organization.slug` got a database default so the previous release keeps working during migration; added local Podman database setup.
- 2026-12-23: Authentication and organizations moved from Clerk to Better Auth (web and API). Mobile still signs in with Clerk.
