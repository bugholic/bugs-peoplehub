# MCP server: company setup from an AI assistant

`POST /api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server (Streamable HTTP, stateless) so a user can set up their organization by talking to Claude, ChatGPT, Cursor or any MCP client: "we have offices in Pune and London, these 6 departments, here's our staff list...".

## How it works

| Piece | File |
|---|---|
| Endpoint (`mcp-handler` 2.x + `@clerk/mcp-tools` `clerkInstrumentHandler`, CORS) | `src/app/api/mcp/route.ts` |
| OAuth protected-resource metadata (RFC 9728) | `src/app/.well-known/oauth-protected-resource/api/mcp/route.ts` |
| Authorization-server metadata mirror for older clients (RFC 8414) | `src/app/.well-known/oauth-authorization-server/route.ts` |
| Resource URL / scopes | `src/lib/mcp/config.ts` |
| Caller -> organization -> app `Session` | `src/lib/mcp/session.ts` |
| Tools, server instructions, `set_up_company` prompt | `src/lib/mcp/tools.ts`, `src/lib/mcp/server.ts` |
| In-process call of the app's own route handlers | `src/lib/mcp/call-route.ts` |

1. **Auth.** Clerk is the OAuth authorization server. The client gets an access token for the user whose audience (`aud`) is this server's URL; `clerkInstrumentHandler` verifies it on every request (401 + `WWW-Authenticate: resource_metadata=...` otherwise). `discoverable: false`: even `tools/list` needs a token, so clients sign in on connect.
2. **Organization.** OAuth tokens carry a user, not an active organization. `resolveMcpSession` lists the user's Clerk memberships: one membership is used automatically; with several, every tool takes an optional `organization` (name, slug or id) and refuses to guess.
3. **Session.** `sessionForMember` (shared with the browser path in `src/lib/authz.ts`) links/provisions the Employee and computes permissions from the Clerk org role + custom access role, exactly as in the web app. The caller must then hold **`org.mcp`** ("Connect AI assistants (MCP)", Roles & permissions; admins always have it), else every tool returns an `McpSessionError` telling them to ask an admin.
4. **Execution.** Each tool runs inside `runAsSession(session, ...)` (AsyncLocalStorage: `getSession()` returns it and the tenant-scoped `db` is bound to its org), and writes go through the existing route handlers (`POST /api/departments`, `POST /api/employees`, ...). Permission checks, zod validation, duplicate rules, tenant scoping and side effects are therefore the API's own; the MCP layer adds only name -> id resolution and batching.

## Tools

Read: `get_company_setup` (start here: everything with ids, what you may change, `stillToDo` checklist), `list_employees`, `list_holidays`, `list_permissions`, `get_leave_balances`.

Write: `update_organization_settings`, `add_departments`, `delete_department`, `add_designations`, `delete_designation`, `create_location`, `update_location`, `create_shift`, `update_shift`, `delete_shift`, `create_leave_type`, `update_leave_type`, `adjust_leave_balance`, `add_holidays`, `delete_holiday`, `add_employees`, `update_employee`, `add_organization_member`, `create_access_role`, `update_access_role`, `update_built_in_role` (MANAGER / EMPLOYEE defaults; ADMIN is fixed), `assign_access_role`.

- Batch tools (`add_departments`, `add_designations`, `add_holidays`, `add_employees`) return `{ created, skipped, failed, summary }`; duplicates are skipped, so re-running is safe; one bad row doesn't stop the rest.
- Departments, designations, locations, shifts and access roles can be given by **name** (case-insensitive) or id; employees/managers by email, employee code or id. An unknown name fails with the list of existing names.
- `add_employees` processes rows in order, so managers listed earlier can be referenced by later rows. It sends no email.
- `adjust_leave_balance` goes through `POST /api/leave/adjustments` (`leave.adjust_balances`; never your own balance): a signed, half-day-step credit/debit for one employee, leave type (code, name or id) and year, logged as a `MANUAL` adjustment and notified to the employee. It is not idempotent, so clients shouldn't retry a success.
- Deletes are annotated `destructiveHint`, so clients ask before running them.

Employee leave self-service (any member, for themselves; needs only `org.mcp`, no setup permission): `get_leave_balances` with `employee` omitted, `preview_leave` (`GET /api/leave/requests/preview`), `apply_leave` (`POST /api/leave/requests`; `leaveType` or combined `parts`, types by code/name/id), `list_my_leave_requests` (`GET /api/leave/requests?scope=mine`), `withdraw_leave` (`POST /api/leave/requests/{id}/cancel`, `destructiveHint`).

- **No attendance tools.** `check_in` / `check_out` / `get_my_attendance` existed briefly on 2026-12-21 and were removed: tool arguments come from the model, which has no device GPS (and claude.ai calls `/api/mcp` from Anthropic's servers, so the request IP isn't the user's), so an assistant punch could only be an unverified `REMOTE` session or one with made-up coordinates. Punches stay in the web and mobile apps, where the geofence applies. If this comes back, do it as a hand-off link to a page that reads the device location and calls the normal punch routes (see DEVLOG D-35).
- Withdraw follows `cancelLeave`: pending, or approved and not yet started (balance restored); combined leave is withdrawn as a whole; started leave needs return-early in the app.

## One-time setup (Clerk Dashboard)

Not done yet for the dev instance (`renewed-hawk-2097`): its authorization-server metadata has no `registration_endpoint`.

1. **Configure -> OAuth applications -> enable Dynamic client registration** (MCP clients such as Claude register themselves). Clerk also turns on the `aud` claim when you add your first MCP server in the Dashboard; the audience check needs it.
2. Make sure the `profile` and `email` scopes are allowed (they are listed in the instance's `scopes_supported`).
3. Production: set `APP_URL` (custom domain) so the resource URL matches what users paste; on Vercel the `VERCEL_*` URLs are added automatically. Behind a proxy that rewrites the request URL, pin it with `MCP_RESOURCE_URL`. Locally the URL is `http://localhost:$PORT/api/mcp` (default 3000); any other origin gets `421`.

## Connecting a client

The URL and step-by-step guides (Claude, Claude Code, ChatGPT, Cursor, VS Code, other clients, access/security notes, troubleshooting) are on **Settings -> Organization structure -> AI assistant connection** (`src/app/(app)/settings/ai-assistant.tsx`), below Email notifications. The card is shown only with the `org.mcp` permission.

- Claude (web/desktop): Settings -> Connectors -> Add custom connector -> paste `https://<host>/api/mcp` -> sign in. Claude's servers must be able to reach the URL, so use a deployed URL or a tunnel, not localhost.
- Claude Code: `claude mcp add --transport http peoplehub https://<host>/api/mcp`, then `/mcp` to sign in.
- MCP Inspector: `npx @modelcontextprotocol/inspector` -> Streamable HTTP -> the URL (CORS is enabled for it).

## Tests

`src/lib/__tests__/mcp.test.ts` (org picking, resource URL, employee leave self-service flow, every write path against the DB through the real registration wrapper, permission refusal, tenant isolation, session resolution incl. first-use linking) and `src/lib/__tests__/mcp-route.test.ts` (`tools/list` JSON Schemas through `mcp-handler`, 401 challenge, metadata). Not yet exercised with a real OAuth token from a live client (needs step 1 above).
