import { metadataCorsHandler, protectedResourceMetadataHandler } from "@clerk/mcp-tools/next";
import { mcpAuthOptions } from "@/lib/mcp/config";

/**
 * RFC 9728 protected-resource metadata for /api/mcp: tells MCP clients that Clerk is the
 * authorization server and which scopes to ask for. The path is the resource URL's path
 * appended to /.well-known/oauth-protected-resource, as RFC 9728 section 3 builds it.
 */
const handler = protectedResourceMetadataHandler({ ...mcpAuthOptions, properties: { resource_name: "PeopleHub" } });
const preflight = metadataCorsHandler();

export { handler as GET, preflight as OPTIONS };
