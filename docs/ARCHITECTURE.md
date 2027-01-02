# Architecture

## Components

- Next.js 16 App Router (`src/app`): pages and route handlers. No middleware; every page and route checks auth.
- PostgreSQL through Prisma 7 (`src/lib/prisma.ts` raw client, `src/lib/db.ts` tenant-scoped client).
- Better Auth (`src/lib/auth.ts`), mounted at `/api/auth/[...all]`.
- Sibling Expo app (`../mobile`), still signing in with Clerk.
- External: Supabase (Postgres, object storage), Google (sign-in, Calendar), SMTP or Resend, Expo push (FCM), GitHub Releases (Android APK), Vercel cron, GitHub Actions.

## Request flow

1. `route()` (`src/lib/authz.ts`) wraps every API handler in `withRequestMemo()` (`src/lib/request-memo.ts`): an `AsyncLocalStorage` map per request so identity, session and organization settings are memoised inside Route Handlers, where React `cache()` does not memoise. Server Components keep using React `cache()`.
2. `getRequestIdentity()` (`src/lib/request-auth.ts`): Better Auth session cookie, else a Clerk bearer token. It returns the user, the organization and the role from `Member`.
3. `sessionForMember()` (`src/lib/authz.ts`): links or creates the `Employee` (`Employee.clerkUserId` holds the auth user id) and computes permissions and plan. Permissions come from the org role or custom role, plus team approval and report rights for anyone with an active direct report.
4. `db` adds `organizationId` to every tenant query. Cron jobs and MCP bind it with `runAsOrganization` / `runAsSession`.

## Activity log

`ActivityLog` is append-only. Routes call `logActivity` / `logChanges` (`src/lib/activity.ts`) after saving, jobs `logSystemActivity`, platform routes `logPlatformActivity`; sign-ins and invitation answers come from the hooks in `src/lib/auth.ts` through `logUserActivity` (`src/lib/activity-record.ts`, separate to avoid an import cycle). Writes are best effort and never fail the request. A new mutating route must record or be listed as exempt in `activity-coverage.test.ts`. Categories and labels: `src/lib/activity-catalog.ts`.

## Events

`src/lib/events.ts` computes birthdays from `EmployeeProfile.dateOfBirth` and work anniversaries from `Employee.joinDate` for a requested `YYYY-MM` (active employees; Feb 29 clamps to Feb 28 in non-leap years; anniversaries need completed years > 0). Announcements are stored in `Announcement` and must reference an `EventTag` (FK `RESTRICT`); default tags (`BIRTHDAY`, `ANNIVERSARY`, `GENERAL`) are seeded once per organization via `Organization.eventTagsSeeded`, keep their `systemKey` after rename, and an in-use tag cannot be deleted. Reading `/api/events` is open to every member; mutations need `events.post` and write activity logs. The daily cron calls `remindTodaysEvents()` (`src/lib/jobs/event-reminders.ts`), which sends one `EVENT_REMINDER` digest per `events.post` holder with a 20-hour dedupe window. The Events feature is not a plan module. Web UI: `/events`, one feed built in the client by `buildEventFeed()` (`src/lib/event-feed.ts`) from 3 monthly responses at a time (12 at most), newest first, without future celebrations; mobile: `(tabs)/events.tsx`, the same feed from its offline cache.

## Push notifications and app updates

- `notify()` creates the in-app notification, emails it and calls `pushNotifications()` (`src/lib/push.ts`), which posts to Expo's push service after the response. `PushDevice` holds one row per Expo token and employee (one per organization of the signed-in login), tied to the Better Auth `Session` (cascade), so signing out ends the pushes. Dead tokens are removed from tickets at once, and from receipts before the phone's next push.
- `GET /api/mobile/version` (public, `src/lib/mobile-release.ts`) returns the `version.json` published with the APK on GitHub, plus `minVersionCode`.

## API routes

`openapi/peoplehub.yaml` is the contract. Areas: employees, leave, attendance, holidays, departments, designations, locations, shifts, roles, notifications, policies, events (birthdays, work anniversaries, announcements, tags), activity (read-only, organization admins), `organization/*` (profile, members, invitations, domain, banner, email), calendar, `me/push-devices`, `mobile/version` (public), `platform/*` (overview, plans, subscriptions, organization deletion and admins: `src/lib/platform-organizations.ts`), cron, `mcp`, `auth/*` (Better Auth). OAuth discovery is under `/.well-known`.

## Database

`prisma/schema.prisma`.

- Tenant tables carry `organizationId`, without a foreign key to `Organization`. A new one must be added to `deleteOrganization()` (a test enforces it).
- `Employee` has composite indexes on `(organizationId, status)`, `(organizationId, departmentId, status)` and `(organizationId, reportingManagerId, status)` for directory, department and reporting queries (migration `20261226030000_employee_tenant_indexes`).
- `PushDevice`: unique `token`, foreign keys to `Employee` and `Session`, both cascading.
- `EventTag` and `Announcement` are tenant tables; announcements reference the tag and the authoring `Employee` with `ON DELETE RESTRICT` (deleted in `deleteOrganization()` before employees). `Announcement` is indexed on `(organizationId, createdAt)` and `(organizationId, tagId)`; `EventTag` has unique `(organizationId, name)` and `(organizationId, systemKey)`.
- `ActivityLog` has no foreign keys and copies names in, so entries survive deletions. Indexed on `(organizationId, createdAt, id)` and by actor and target.
- Platform: `Organization` (also the Better Auth organization), `Plan`, `Subscription`, `SubscriptionEvent`.
- Identity: `User`, `Session`, `Account`, `Verification`, `Member`, `Invitation`.
- OAuth for MCP: `Jwks`, `OauthClient`, `OauthResource`, `OauthClientResource`, `OauthRefreshToken`, `OauthAccessToken`, `OauthConsent`, `OauthClientAssertion`.
