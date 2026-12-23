# Plan: Clerk -> Better Auth (web/API first, Expo app later)

Status: web/API (phases 1-7 and 9) implemented 2026-12-23, not yet cut over. Phase 8 (Expo app) not started. See `docs/DEVLOG.md`.

## Locked decisions

- Migrate the Next.js web app and API first; keep the sibling Expo app (`../mobile`) on Clerk temporarily.
- Sign-in methods: email + password and Google OAuth.
- Import existing Clerk users, organizations and memberships with IDs preserved. Existing users sign in with Google or set a password through Forgot Password.
- Full organization parity except organization deletion.

## Required transition guardrail

Keeping mobile on Clerk is safe for imported users and organizations because their IDs are preserved, but not for entities created after the migration:

- A user created only in Better Auth has no Clerk account, so mobile cannot sign them in.
- An organization created only in Better Auth does not exist in Clerk, so mobile cannot select it.

Recommended approach: treat web/API as phase 1 and mobile as a fast-follow in the same release window. Keep new-user and new-organization self-serve creation feature-flagged until mobile ships. Mirroring new Better Auth accounts into Clerk would be brittle and is not recommended.

## Target architecture

- **Packages:** `better-auth`, `@better-auth/prisma-adapter`, `@better-auth/mcp`; keep `@clerk/backend` only for the mobile token bridge until mobile migrates.
- **Authentication:** `src/lib/auth.ts` exports the Better Auth instance with the Prisma adapter, email/password, Google, organization and MCP plugins. Mount it at `/api/auth/[...all]`; remove `src/proxy.ts` and `clerkMiddleware()`.
- **Single organization table:** configure the organization plugin's `schema.organization.modelName` to `"Organization"` and extend the existing Prisma model with `slug`, `logo`, `updatedAt` so Better Auth and the app share one tenant row. Creation hooks set `empPrefix` and ensure the trial subscription. This avoids a duplicate org table and keeps `Organization` IDs intact.
- **Auth tables:** add `User`, `Session`, `Account`, `Verification`, `Member`, `Invitation`. The Prisma adapter uses `dbUnscoped`; add these models to `PLATFORM_MODELS` so accidental tenant-scoped `db` usage fails visibly.
- **Roles:** map Better Auth `owner`/`admin` -> app `ADMIN`, custom role `manager` -> `MANAGER`, `member` -> `EMPLOYEE`. Fine-grained product permissions remain in `AccessRole` and `Organization.roleDefaults`; Better Auth access control only governs organization/member/invitation operations.
- **Server identity:** a central request-auth module resolves identity from either:
  - Better Auth cookie session: user + `activeOrganizationId` + current membership role.
  - Mobile bridge: `Authorization: Bearer <Clerk JWT>` verified with `@clerk/backend` `verifyToken()`, resolving `sub`, `org_id` and `org_role`. No Clerk middleware is needed.
  The resolver verifies current membership rather than trusting a stale `activeOrganizationId`. Both `src/lib/db.ts` and `src/lib/authz.ts` consume this module, avoiding the current `auth()` calls and circular imports.
- **Identity linkage:** preserve existing IDs, keep `Employee.clerkUserId` during cutover, and rename it to `authUserId` only after the mobile bridge is removed. `sessionForMember` accepts a Better Auth/Clerk-bridge user profile instead of a Clerk `User`.
- **Web UI:** remove `ClerkProvider` and `@clerk/nextjs`; add `authClient` with the organization plugin. Build sign-in, sign-up, verify-email, forgot/reset-password and account pages (change password, link Google, sign out other sessions). Replace `TaskChooseOrganization`, `OrganizationSwitcher` and `SignOutButton` with custom components using Better Auth organization APIs.
- **Organization management:** replace Clerk backend calls in members, candidates, invitations, domain, profile and select-org routes with Better Auth organization APIs plus local queries. Preserve create/switch/rename, member roles/removal, invites/revoke, add-existing-user picker, domain auto-join and platform console listing. Do not expose organization deletion.
- **Domain join:** run server-side after authentication using the user's verified email; create Better Auth memberships while retaining plan-limit checks. Candidate lookup reads verified Better Auth users on the claimed domain.
- **Email:** verification and password-reset emails use the server-default mailer; organization invitations use the inviting org's sender when configured, otherwise the server default. Imported users have no password credential, so Forgot Password must work for them; verify Better Auth's behavior and use a locked placeholder credential account only if required.
- **Google Calendar:** Better Auth Google account stores offline access/refresh tokens. Calendar reads tokens from the Better Auth account and refreshes through Better Auth; a connect route requests the incremental calendar scope. Existing users reconnect once because Clerk tokens cannot be imported.
- **MCP:** replace `@clerk/mcp-tools` instrumentation and `.well-known` routes with the Better Auth MCP plugin. Organization selection comes from Better Auth memberships; existing MCP clients reauthorize.
- **Platform admin:** `PLATFORM_ADMIN_EMAILS` stays; identity comes from the Better Auth session. Remove Clerk organization syncing because the local `Organization` table is now authoritative.
- **Env:** add `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; keep `CLERK_SECRET_KEY` only for the mobile bridge. Configure Google's redirect URI for `/api/auth/callback/google`.

## Implementation phases

1. **Foundation:** install packages, configure env, add auth models and extend `Organization`; verify organization-model reuse with the Prisma adapter. Fallback if unsupported: separate `AuthOrganization` model mirrored 1:1.
2. **Server auth runtime:** add Better Auth config, request-identity resolver, mobile Clerk bridge, role mapping, and adapt `db.ts`, `authz.ts`, `provision.ts`, `org.ts`, platform auth and tests.
3. **Web auth:** build auth screens/account page, add `/api/auth/[...all]`, migrate select-org and switcher/sign-out UI, remove Clerk provider/middleware.
4. **Organizations:** migrate member/invitation/candidate/profile/domain routes and domain auto-join to Better Auth; ensure parity without delete.
5. **Emails:** wire verification/reset/invitation hooks through the existing mailer and templates.
6. **Integrations:** migrate Google Calendar, MCP OAuth and platform console.
7. **Import and cutover:** add an idempotent Clerk -> Better Auth import script with dry-run and reconciliation; back up, import, deploy, test, notify users, then retire Clerk sign-in.
8. **Mobile follow-up:** migrate `../mobile` to `@better-auth/expo`, then remove the Clerk bridge, Clerk env keys and `@clerk/*` dependencies.
9. **Docs/tests:** update `docs/DEVLOG.md` with decisions, project docs and `openapi/peoplehub.yaml` for auth/org changes.

## Import rules

- Preserve Clerk user IDs, organization IDs and existing `Employee.clerkUserId` values.
- Mark Clerk-verified emails as verified; no password hashes are copied.
- Map Clerk `org:admin` -> Better Auth `admin`, with the earliest admin promoted to `owner`; `org:manager` -> `manager`; `org:member` -> `member`.
- Preserve existing organization profile, prefix, domain, subscription and member rows.
- Pending Clerk invitation links cannot be reused; recreate pending invitations with fresh Better Auth tokens and resend, or list them for admin re-invite.

## Verification

- Update the 25 test files that mock `@clerk/nextjs` to mock the new request-auth module; add tests for role mapping, mobile bearer verification, domain join, import mapping and organization hooks.
- Run `npm test` with non-DB tests, `npm run lint`, `npx tsc --noEmit`, and `npm run build` as applicable; DB-backed verification must use a disposable database because local env points at production.
- Import dry-run and row-count reconciliation before cutover; smoke-test web login, password reset, Google login/linking, org switching, invitations, mobile bearer API calls, MCP reauthorization and Calendar reconnect.

## Tradeoffs

- Users must reauthenticate; Clerk sessions, Calendar grants and MCP tokens cannot be migrated.
- Users with a secondary verified company email in Clerk may need admin addition or primary-email use because Better Auth's user has one email; domain checks use the verified primary email.
- No organization deletion is exposed.
- The mobile bridge and Clerk secret stay until the Expo migration completes; new-user/org creation must be gated during that window.

## Estimated effort

Pure AI coding time: approximately 5-8 hours of active agent runtime for web/API, plus approximately 1-2 hours for the Expo follow-up. Realistically expect 8-12 hours elapsed across context resets, test runs and self-fixes, excluding human review, Google OAuth console setup, DB migration execution and testing on real accounts/devices.

Developer-day equivalent: roughly 7-9 focused dev-days for web/API, or about 1.5-2.5 weeks to production cutover depending on review and deployment windows.
