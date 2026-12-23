# Cutover runbook: Clerk → Better Auth

> **Import done (2026-12-23).** Kept as a record. `npm run auth:import` has since been removed; the script is in git at commit `a79c23e`.

## What carries over

- **Unchanged:** every user and organization ID, so employees, attendance, leave, roles and policies are untouched.
- **Imported:** users with a verified primary email, Google account links, organizations, memberships and roles (earliest admin becomes owner), pending invitations.
- **Not carried:** sessions (everyone signs in again), Google tokens (reconnect Calendar), MCP grants (reauthorize clients), old invitation links (resend), Clerk passwords (measured 2026-12-23 on the test instance: 0 of 14 users have one), organization logo upload and "leave organization" screens.
- **Keep the Clerk instance:** the mobile app signs in with it, and imported logos and avatars are Clerk image URLs.

## Before the day

1. Commit the branch and open a PR. Don't merge yet.
2. Find which Clerk instance production uses (the `CLERK_SECRET_KEY` in Vercel). If it isn't the one in local `.env`, set `$env:CLERK_SECRET_KEY` for every import below.
3. Google Cloud: add `https://<domain>/api/auth/callback/google`; publish the OAuth consent screen (in "Testing" only listed test users can sign in).
4. Vercel env: `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` (new, and never change it), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAIL_PROVIDER` and its settings. Keep `CLERK_SECRET_KEY`.
5. Rehearse on a copy of production (below).
6. Test the mobile app against that rehearsal. The bearer bridge has only been tested with a mock.

## Rehearsal (PowerShell, writes nothing to production)

```powershell
$env:PROD_URL = "<production DIRECT_URL>"
podman run --rm -v "$HOME\peoplehub-backups:/backup" docker.io/library/postgres:17 pg_dump "$env:PROD_URL" --schema=public -Fc -f /backup/prod.dump
podman run -d --name peoplehub-rehearsal -e POSTGRES_PASSWORD=rehearsal -p 127.0.0.1:5435:5432 -v "$HOME\peoplehub-backups:/backup" docker.io/library/postgres:17
podman exec peoplehub-rehearsal createdb -U postgres rehearsal
podman exec peoplehub-rehearsal pg_restore -U postgres -d rehearsal --no-owner --no-privileges /backup/prod.dump   # "schema public already exists" is harmless
$env:DATABASE_URL = $env:DIRECT_URL = "postgresql://postgres:rehearsal@127.0.0.1:5435/rehearsal"
npx prisma migrate deploy
npm run auth:import
npm run auth:import -- --apply
npm run dev   # shell variables override .env and .env.local
```

The copy holds real personal data: remove it afterwards (`podman rm -f -v peoplehub-rehearsal`, delete the dump, `Remove-Item Env:DATABASE_URL, Env:DIRECT_URL, Env:PROD_URL`).

## Checks (run after every import)

```sql
-- Employees whose login wasn't imported: expect 0 rows.
select "empCode", email from "Employee" e where "clerkUserId" is not null and not exists (select 1 from "User" u where u.id = e."clerkUserId");
-- Organizations nobody can administer: expect 0 rows (or only empty ones).
select id, name from "Organization" o where not exists (select 1 from "Member" m where m."organizationId" = o.id and m.role in ('owner','admin'));
-- Tables without row level security: expect 0 rows.
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;
```

## Cutover

1. Announce a short freeze: no invitations, role changes or removals in Clerk until done (re-running the import never updates or deletes rows).
2. Take a fresh `pg_dump` of production.
3. Set `$env:DATABASE_URL` and `$env:DIRECT_URL` to production. `.env.local` points at the local database, so without this the commands go there.
4. `npx prisma migrate deploy` (the live Clerk release keeps working).
5. `npm run auth:import`, read "Needs attention", then `-- --apply`. Run the checks.
6. Merge to `main` to deploy. Unset the shell variables.
7. Smoke test: Google sign-in, password reset, organization switch, dashboard, check in and out, mobile app, one MCP client.
8. Send pending invitees their new links.

## Rollback

Promote the previous deployment in Vercel. The migrations only add, so the Clerk release runs on the migrated database. Members, roles and accounts changed after cutover exist only in Better Auth and must be redone in Clerk.
