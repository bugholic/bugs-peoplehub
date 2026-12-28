# Architecture

## Components

- Next.js 16 App Router (`src/app`): pages and route handlers. No middleware; every page and route checks auth.
- PostgreSQL through Prisma 7 (`src/lib/prisma.ts` raw client, `src/lib/db.ts` tenant-scoped client).
- Better Auth (`src/lib/auth.ts`), mounted at `/api/auth/[...all]`.
- Sibling Expo app (`../mobile`), still signing in with Clerk.
- External: Supabase (Postgres, object storage), Google (sign-in, Calendar), SMTP or Resend, Vercel cron, GitHub Actions.

## Request flow

1. `route()` (`src/lib/authz.ts`) wraps every API handler in `withRequestMemo()` (`src/lib/request-memo.ts`): an `AsyncLocalStorage` map per request so identity, session and organization settings are memoised inside Route Handlers, where React `cache()` does not memoise. Server Components keep using React `cache()`.
2. `getRequestIdentity()` (`src/lib/request-auth.ts`): Better Auth session cookie, else a Clerk bearer token. It returns the user, the organization and the role from `Member`.
3. `sessionForMember()` (`src/lib/authz.ts`): links or creates the `Employee` (`Employee.clerkUserId` holds the auth user id) and computes permissions and plan. Permissions come from the org role or custom role, plus team approval and report rights for anyone with an active direct report.
4. `db` adds `organizationId` to every tenant query. Cron jobs and MCP bind it with `runAsOrganization` / `runAsSession`.

## Activity log

`ActivityLog` is append-only. Routes call `logActivity` / `logChanges` (`src/lib/activity.ts`) after saving, jobs `logSystemActivity`, platform routes `logPlatformActivity`; sign-ins and invitation answers come from the hooks in `src/lib/auth.ts` through `logUserActivity` (`src/lib/activity-record.ts`, separate to avoid an import cycle). Writes are best effort and never fail the request. A new mutating route must record or be listed as exempt in `activity-coverage.test.ts`. Categories and labels: `src/lib/activity-catalog.ts`.

## API routes

`openapi/peoplehub.yaml` is the contract. Areas: employees, leave, attendance, holidays, departments, designations, locations, shifts, roles, notifications, policies, activity (read-only, organization admins), `organization/*` (profile, members, invitations, domain, banner, email), calendar, `platform/*` (overview, plans, subscriptions, organization deletion and admins: `src/lib/platform-organizations.ts`), cron, `mcp`, `auth/*` (Better Auth). OAuth discovery is under `/.well-known`.

## Database

`prisma/schema.prisma`.

- Tenant tables carry `organizationId`, without a foreign key to `Organization`. A new one must be added to `deleteOrganization()` (a test enforces it).
- `Employee` has composite indexes on `(organizationId, status)`, `(organizationId, departmentId, status)` and `(organizationId, reportingManagerId, status)` for directory, department and reporting queries (migration `20261226030000_employee_tenant_indexes`).
- `ActivityLog` has no foreign keys and copies names in, so entries survive deletions. Indexed on `(organizationId, createdAt, id)` and by actor and target.
- Platform: `Organization` (also the Better Auth organization), `Plan`, `Subscription`, `SubscriptionEvent`.
- Identity: `User`, `Session`, `Account`, `Verification`, `Member`, `Invitation`.
- OAuth for MCP: `Jwks`, `OauthClient`, `OauthResource`, `OauthClientResource`, `OauthRefreshToken`, `OauthAccessToken`, `OauthConsent`, `OauthClientAssertion`.
