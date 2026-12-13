import { authorizationServerMetadataHandler, metadataCorsHandler } from "@clerk/mcp-tools/next";

/**
 * RFC 8414 metadata of the Clerk authorization server, mirrored at this origin for older MCP
 * clients (2025-03-26 spec) that look for it here instead of following the resource metadata.
 */
const handler = authorizationServerMetadataHandler();
const preflight = metadataCorsHandler();

export { handler as GET, preflight as OPTIONS };
