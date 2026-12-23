import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "mcp-handler";
import { auth } from "@/lib/auth";
import { MCP_SCOPES, mcpResourceUrl } from "@/lib/mcp/config";
import { McpSessionError, resolveMcpSession } from "@/lib/mcp/session";
import { registerPeopleHubTools, SERVER_INFO, SERVER_INSTRUCTIONS } from "@/lib/mcp/server";

/**
 * MCP endpoint (Streamable HTTP) so an AI assistant (Claude, ChatGPT, Cursor...) can set up the
 * company on the user's behalf. Better Auth is the OAuth authorization server: the client signs the
 * user in, gets an access token whose audience is this URL, and every tool then runs as that
 * user in their organization (src/lib/mcp/session.ts), with their PeopleHub permissions.
 */
const handler = createMcpHandler(
  (server) =>
    registerPeopleHubTools(
      server,
      async (userId, organization) => {
        if (!userId) throw new McpSessionError("Sign in to PeopleHub to use this tool.");
        return resolveMcpSession(userId, organization);
      },
      (authInfo) => authInfo?.extra?.userId as string | undefined,
    ),
  { serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS },
);

// Verifies signature, issuer, audience, expiry and scopes, then hands mcp-handler the caller.
const authed = requireMcpAuth(
  auth,
  (req, claims) => {
    (req as Request & { auth?: unknown }).auth = {
      token: req.headers.get("authorization")?.replace(/^\S+\s+/, "") ?? "",
      clientId: String(claims.azp ?? claims.client_id ?? ""),
      scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
      expiresAt: claims.exp,
      extra: { userId: claims.sub },
    };
    return handler(req);
  },
  { resource: mcpResourceUrl(), requiredScopes: MCP_SCOPES },
);

// Browser-based clients (MCP Inspector) need CORS to read the 401 challenge; tokens are bearer, never cookies.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

async function withCors(req: Request) {
  const res = await authed(req);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

const preflight = () => new Response(null, { status: 204, headers: corsHeaders });

export const maxDuration = 60;
export { withCors as GET, withCors as POST, withCors as DELETE, preflight as OPTIONS };
