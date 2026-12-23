# Work log (STAR)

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
