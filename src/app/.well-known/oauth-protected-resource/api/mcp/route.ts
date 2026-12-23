import { authBaseUrl, MCP_SCOPES, mcpResourceUrl } from "@/lib/mcp/config";

/**
 * RFC 9728 protected-resource metadata for /api/mcp: tells MCP clients which authorization server
 * to use and which scopes to ask for. The path is the resource URL's path appended to
 * /.well-known/oauth-protected-resource, as RFC 9728 section 3 builds it.
 */
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" };

export function GET() {
  return Response.json(
    {
      resource: mcpResourceUrl(),
      authorization_servers: [`${authBaseUrl()}/api/auth`],
      scopes_supported: [...MCP_SCOPES, "offline_access"],
      bearer_methods_supported: ["header"],
      resource_name: "PeopleHub",
    },
    { headers: cors },
  );
}

export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
