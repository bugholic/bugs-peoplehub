import type { McpAuthOptions } from "@clerk/mcp-tools/next";

export const MCP_PATH = "/api/mcp";

const origin = (u: string) => new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).origin;

/**
 * The exact URL(s) MCP clients connect to. It is the OAuth audience (`resource`) Clerk checks on
 * every access token, so a token minted for another app on this Clerk instance can't be replayed
 * here. Several origins are allowed (prod domain, Vercel preview, localhost); each request uses
 * the one matching its own origin.
 *
 * Locally it is http://localhost:$PORT (default 3000). Set MCP_RESOURCE_URL to pin a single URL when the app runs behind a proxy that rewrites the
 * request URL (self-hosted `next start`), or APP_URL for a custom domain.
 */
export function mcpResourceUrl(env: Record<string, string | undefined> = process.env): string | string[] {
  if (env.MCP_RESOURCE_URL) return env.MCP_RESOURCE_URL;
  const origins = new Set<string>();
  for (const u of [env.APP_URL, env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_BRANCH_URL, env.VERCEL_URL]) if (u) origins.add(origin(u));
  if (env.NODE_ENV !== "production" || !origins.size) origins.add(`http://localhost:${env.PORT || 3000}`);
  return [...origins].map((o) => o + MCP_PATH);
}

/** Shared by the MCP route and its protected-resource metadata route, so both name the same resource and scopes. */
export const mcpAuthOptions = {
  resourceUrl: mcpResourceUrl(),
  requiredScopes: ["profile", "email"],
  // Require the token for every request (including tools/list) so clients sign in when they connect.
  discoverable: false,
} satisfies McpAuthOptions;
