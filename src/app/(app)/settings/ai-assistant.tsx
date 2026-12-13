"use client";

import { useState, useSyncExternalStore } from "react";
import { Button, Card, CardTitle, Input } from "@/components/ui";

const MCP_PATH = "/api/mcp";
const noop = () => () => {};

/**
 * How to connect an AI assistant to the MCP endpoint (src/app/api/mcp/route.ts) so it can set up
 * the company by conversation. The URL is this deployment's origin, read on the client.
 */
export function AiAssistantSetup() {
  // Server render has no window: render empty there and fill in on the client without a hydration mismatch.
  const url = useSyncExternalStore(noop, () => window.location.origin + MCP_PATH, () => "");
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied((c) => (c === label ? null : c)), 1500);
  }

  const claudeCode = `claude mcp add --transport http peoplehub ${url}`;

  return (
    <Card className="mb-6">
      <CardTitle>Set up with an AI assistant</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        Connect Claude, ChatGPT, Cursor or any MCP client and describe your company in plain language: it can add departments, designations, locations, shifts,
        holidays, leave types, employees and roles for you. You sign in with your PeopleHub account, and it can only do what you could do here.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input readOnly value={url} aria-label="MCP server URL" className="min-w-64 flex-1 font-mono text-xs sm:max-w-md" />
        <Button variant="secondary" onClick={() => copy("url", url)} disabled={!url}>
          {copied === "url" ? "Copied" : "Copy URL"}
        </Button>
      </div>
      <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
        <li>
          <span className="font-medium text-foreground">Claude (web or desktop):</span> Settings → Connectors → Add custom connector, paste the URL, then sign in.
          Try: “Set up my company in PeopleHub”.
        </li>
        <li className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">Claude Code:</span>
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{claudeCode}</code>
          <Button variant="ghost" size="sm" onClick={() => copy("cc", claudeCode)} disabled={!url}>
            {copied === "cc" ? "Copied" : "Copy"}
          </Button>
        </li>
        <li>
          <span className="font-medium text-foreground">Other clients:</span> add a remote (Streamable HTTP) MCP server with this URL; they handle the sign-in.
        </li>
      </ul>
    </Card>
  );
}
