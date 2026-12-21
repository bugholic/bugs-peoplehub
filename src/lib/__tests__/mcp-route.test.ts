import { describe, expect, it } from "vitest";
import { createMcpHandler } from "mcp-handler";
import { registerPeopleHubTools, SERVER_INFO } from "../mcp/server";
import { MCP_TOOLS } from "../mcp/tools";

const rpc = (method: string, params: Record<string, unknown> = {}, id = 1) =>
  new Request("http://localhost:3000/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });

/** Reads a JSON-RPC response sent as plain JSON or as one SSE `data:` event. */
async function body(res: Response) {
  const text = await res.text();
  const json = text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
  return JSON.parse(json);
}

describe("MCP protocol surface", () => {
  // Session resolution is never reached by tools/list.
  const handler = createMcpHandler((server) => registerPeopleHubTools(server, async () => Promise.reject(new Error("unused")), () => undefined), {
    serverInfo: SERVER_INFO,
  });

  it("lists every tool with a JSON Schema and the optional organization argument", async () => {
    const res = await handler(rpc("tools/list"));
    expect(res.status).toBe(200);
    const { result } = await body(res);
    expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual(MCP_TOOLS.map((t) => t.name).sort());
    const addEmployees = result.tools.find((t: { name: string }) => t.name === "add_employees");
    expect(addEmployees.inputSchema.type).toBe("object");
    expect(addEmployees.inputSchema.properties.organization).toBeDefined();
    expect(addEmployees.inputSchema.required).toEqual(["employees"]);
    expect(result.tools.find((t: { name: string }) => t.name === "delete_department").annotations.destructiveHint).toBe(true);
  });

  it("offers leave self-service but no check-in/out: an assistant can't verify the person's location", () => {
    const names = MCP_TOOLS.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["apply_leave", "withdraw_leave", "list_my_leave_requests", "preview_leave", "get_leave_balances"]));
    expect(names.filter((n) => /check_?(in|out)|attendance|punch/i.test(n))).toEqual([]);
  });

  it("offers the setup prompt", async () => {
    const { result } = await body(await handler(rpc("prompts/list")));
    expect(result.prompts.map((p: { name: string }) => p.name)).toContain("set_up_company");
  });
});

// The real route with Clerk auth: needs the instance's keys (from .env), but no network for these.
describe.skipIf(!process.env.CLERK_SECRET_KEY || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)("MCP route auth", () => {
  it("answers a request without a token with a 401 that points to the resource metadata", async () => {
    const { POST } = await import("@/app/api/mcp/route");
    const res = await POST(rpc("tools/list"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"');
    expect(res.headers.get("access-control-expose-headers")).toContain("WWW-Authenticate");
  });

  it("serves protected-resource metadata naming Clerk as the authorization server", async () => {
    const { GET } = await import("@/app/.well-known/oauth-protected-resource/api/mcp/route");
    const res = await GET(new Request("http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"));
    const meta = await res.json();
    expect(meta.resource).toBe("http://localhost:3000/api/mcp");
    expect(meta.authorization_servers[0]).toMatch(/^https:\/\/.+clerk/);
    expect(meta.scopes_supported).toEqual(["profile", "email"]);
  });
});
