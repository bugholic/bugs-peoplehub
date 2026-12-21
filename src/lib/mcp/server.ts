import { z } from "zod";
import type { AuthInfo, McpServer } from "@modelcontextprotocol/server";
import { ApiError, runAsSession } from "@/lib/authz";
import { McpSessionError } from "./session";
import { MCP_TOOLS, ToolError, type ToolContext } from "./tools";

export const SERVER_INFO = { name: "peoplehub", version: "1.0.0" };

export const SERVER_INSTRUCTIONS = `PeopleHub is an HR system (employees, attendance, leave). These tools set up and maintain the signed-in user's company in it, and let any employee handle their own attendance and leave.
- Self-service (any employee, for themselves; no setup needed, so don't start with get_company_setup): get_my_attendance, check_in, check_out, get_leave_balances (omit employee), preview_leave, apply_leave, list_my_leave_requests, withdraw_leave. Check-ins from an assistant carry no location, so they count as remote work for HR to review. Confirm the details with the user before apply_leave or withdraw_leave.
- For company setup, call get_company_setup first: it returns ids, what the user may change, and a checklist of what is missing.
- Every call acts as the signed-in user with their PeopleHub permissions; a refusal means they lack that permission, so tell them instead of retrying.
- Prefer the batch tools (add_departments, add_designations, add_holidays, add_employees) and refer to departments, designations, locations, shifts and managers by name.
- Typical order: organization settings -> locations -> shifts -> departments -> designations -> leave types -> holidays -> employees (managers first) -> access roles -> members.
- Read back what you are about to create when the user gave you a list, and confirm before any delete or deactivation.
- If the user belongs to several organizations, ask which one and pass it as \`organization\` on every call.`;

const organizationArg = z
  .string()
  .optional()
  .describe("Only needed if you belong to more than one organization: its name, slug or id.");

const text = (value: unknown) => [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }];

/** Resolves who is calling (and in which organization) for one tool call. */
export type ResolveContext = (userId: string | undefined, organization: string | undefined) => Promise<ToolContext>;

/**
 * Registers every tool on `server`. Each call resolves the caller's session, then runs the tool
 * with it bound (runAsSession), so the route handlers it calls see that person and organization.
 */
export function registerPeopleHubTools(server: McpServer, resolve: ResolveContext, userIdOf: (authInfo: AuthInfo | undefined) => string | undefined) {
  for (const tool of MCP_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input.extend({ organization: organizationArg }),
        annotations: { title: tool.title, openWorldHint: false, ...tool.annotations },
      },
      async (args, ctx) => {
        const { organization, ...rest } = args as Record<string, unknown> & { organization?: string };
        try {
          const context = await resolve(userIdOf(ctx.http?.authInfo), organization);
          const result = await runAsSession(context.session, () => tool.run(rest, context));
          return { content: text(result) };
        } catch (e) {
          if (e instanceof ToolError || e instanceof McpSessionError) return { content: text(e.message), isError: true };
          if (e instanceof ApiError) return { content: text(e.message), isError: true };
          console.error(`MCP tool ${tool.name} failed`, e);
          return { content: text("Something went wrong on the PeopleHub side. Try again, or do this step in the web app."), isError: true };
        }
      },
    );
  }

  server.registerPrompt(
    "set_up_company",
    {
      title: "Set up my company",
      description: "Walk through setting up the organization in PeopleHub step by step.",
      argsSchema: z.object({ details: z.string().optional().describe("Anything you already know: company name, offices, departments, a staff list...") }),
    },
    ({ details }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Help me set up my company in PeopleHub. First call get_company_setup to see what exists and what I'm allowed to change. " +
              "Then go through what is missing one area at a time (settings, locations, shifts, departments, designations, leave types, holidays, employees, roles), " +
              "asking me for the details you need and proposing sensible defaults. Show me what you're about to create before each batch, then create it and report what was created, skipped or failed." +
              (details ? `\n\nWhat I can tell you already:\n${details}` : ""),
          },
        },
      ],
    }),
  );
}
