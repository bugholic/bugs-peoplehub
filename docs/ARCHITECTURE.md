# Architecture

## Components

- Next.js 16 App Router (`src/app`): pages and route handlers. No middleware; every page and route checks auth.
- PostgreSQL through Prisma 7 (`src/lib/prisma.ts` raw client, `src/lib/db.ts` tenant-scoped client).
- Better Auth (`src/lib/auth.ts`), mounted at `/api/auth/[...all]`.
- Sibling Expo app (`../mobile`), still signing in with Clerk.
- External: Supabase (Postgres, object storage), Google (sign-in, Calendar), SMTP or Resend, Vercel cron, GitHub Actions.

## Request flow

1. `getRequestIdentity()` (`src/lib/request-auth.ts`): Better Auth session cookie, else a Clerk bearer token. It returns the user, the organization and the role from `Member`.
2. `sessionForMember()` (`src/lib/authz.ts`): links or creates the `Employee` (`Employee.clerkUserId` holds the auth user id) and computes permissions and plan.
3. `db` adds `organizationId` to every tenant query. Cron jobs and MCP bind it with `runAsOrganization` / `runAsSession`.

## API routes

`openapi/peoplehub.yaml` is the contract. Areas: employees, leave, attendance, holidays, departments, designations, locations, shifts, roles, notifications, policies, `organization/*` (profile, members, invitations, domain, banner, email), calendar, `platform/*` (overview, plans, subscriptions, organization deletion and admins: `src/lib/platform-organizations.ts`), cron, `mcp`, `auth/*` (Better Auth). OAuth discovery is under `/.well-known`.

## Database

`prisma/schema.prisma`.

- Tenant tables carry `organizationId`, without a foreign key to `Organization`. A new one must be added to `deleteOrganization()` (a test enforces it).
- Platform: `Organization` (also the Better Auth organization), `Plan`, `Subscription`, `SubscriptionEvent`.
- Identity: `User`, `Session`, `Account`, `Verification`, `Member`, `Invitation`.
- OAuth for MCP: `Jwks`, `OauthClient`, `OauthResource`, `OauthClientResource`, `OauthRefreshToken`, `OauthAccessToken`, `OauthConsent`, `OauthClientAssertion`.
