import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";

/**
 * RFC 8414 metadata, at the origin for older MCP clients (2025-03-26 spec) that look for it here
 * instead of following the resource metadata. The issuer-path form is in ./api/auth.
 */
const metadata = oauthProviderAuthServerMetadata(auth, { headers: { "Access-Control-Allow-Origin": "*" } });

const preflight = () =>
  new Response(null, {
    status: 204,
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" },
  });

export { metadata as GET, preflight as OPTIONS };
