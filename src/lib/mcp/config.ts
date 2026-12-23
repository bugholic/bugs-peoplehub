export const MCP_PATH = "/api/mcp";

/** Scopes an access token needs on /api/mcp; also named by the protected-resource metadata. */
export const MCP_SCOPES = ["profile", "email"];

type Env = Record<string, string | undefined>;

const origin = (u: string) => new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).origin;

/** The public origin of the app: the OAuth issuer and the base of every auth link. Locally http://localhost:$PORT. */
export function authBaseUrl(env: Env = process.env): string {
  const configured = env.BETTER_AUTH_URL || env.APP_URL || env.VERCEL_PROJECT_PRODUCTION_URL;
  return configured ? origin(configured) : `http://localhost:${env.PORT || 3000}`;
}

/**
 * The URL MCP clients connect to. It is the OAuth audience (`resource`) checked on every access
 * token. Set MCP_RESOURCE_URL when clients reach the app on a different URL than BETTER_AUTH_URL.
 * Better Auth requires HTTPS here (HTTP only on localhost).
 */
export function mcpResourceUrl(env: Env = process.env): string {
  return env.MCP_RESOURCE_URL || authBaseUrl(env) + MCP_PATH;
}
