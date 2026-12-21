"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Card, CardTitle, Input, Segmented } from "@/components/ui";

const MCP_PATH = "/api/mcp";
const noop = () => () => {};

type Client = "claude" | "claude-code" | "chatgpt" | "cursor" | "vscode" | "other";

const CLIENTS = [
  { value: "claude", label: "Claude" },
  { value: "claude-code", label: "Claude Code" },
  { value: "chatgpt", label: "ChatGPT" },
  { value: "cursor", label: "Cursor" },
  { value: "vscode", label: "VS Code" },
  { value: "other", label: "Other" },
] as const;

const CAN_DO = [
  "Organization settings: time zone and weekly off",
  "Office locations, shifts, departments and designations",
  "Leave types and the holiday calendar",
  "Employees (in bulk, managers by email), access roles and members",
  "Your own attendance and leave: check in / out, apply for and withdraw leave, see balances",
];

const PROMPTS = [
  "Set up my company in PeopleHub",
  "Add departments Engineering, Sales and HR, and a 10:00–19:00 general shift",
  "Add these 12 employees from the list below; Priya manages the Sales team",
  "Check me in",
  "Apply for casual leave next Friday for a family function",
];

/** Copy-to-clipboard with a short "Copied" state per item. */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(id: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  }
  return [copied, copy] as const;
}

function Snippet({ id, value, copied, onCopy, disabled }: { id: string; value: string; copied: string | null; onCopy: (id: string, v: string) => void; disabled: boolean }) {
  return (
    <div className="relative mt-2">
      <pre className="overflow-x-auto rounded-md border bg-muted/60 p-3 pr-20 font-mono text-xs leading-relaxed text-foreground">{value}</pre>
      <Button variant="ghost" size="sm" className="absolute right-1.5 top-1.5" onClick={() => onCopy(id, value)} disabled={disabled}>
        {copied === id ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground marker:text-foreground">{children}</ol>;
}

const B = ({ children }: { children: ReactNode }) => <span className="font-medium text-foreground">{children}</span>;

/**
 * Settings → AI assistant connection: how to connect an MCP client to this deployment's MCP
 * endpoint (src/app/api/mcp/route.ts). Shown with the `org.mcp` permission, which the endpoint
 * also requires (src/lib/mcp/session.ts). The URL is this deployment's origin, read on the client.
 */
export function AiAssistantSetting() {
  // Server render has no window: render empty there and fill in on the client without a hydration mismatch.
  const url = useSyncExternalStore(noop, () => window.location.origin + MCP_PATH, () => "");
  const isLocal = useSyncExternalStore(noop, () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname), () => false);
  const [client, setClient] = useState<Client>("claude");
  const [copied, copy] = useCopy();
  const snippet = (id: string, value: string) => <Snippet id={id} value={value} copied={copied} onCopy={copy} disabled={!url} />;

  const claudeCode = `claude mcp add --transport http peoplehub ${url}`;
  const cursorJson = JSON.stringify({ mcpServers: { peoplehub: { url } } }, null, 2);
  const vscodeJson = JSON.stringify({ servers: { peoplehub: { type: "http", url } } }, null, 2);

  return (
    <Card className="mb-6">
      <CardTitle action={<span className="text-xs font-medium text-muted-foreground">MCP · Streamable HTTP · OAuth</span>}>AI assistant connection</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        Connect Claude, ChatGPT, Cursor or any client that supports the Model Context Protocol (MCP), then describe your company in plain language and it sets PeopleHub up for
        you, or check in and apply for leave by asking. Each person signs in with their own PeopleHub account, and the assistant can only do what that person could do here.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Input readOnly value={url} aria-label="MCP server URL" className="min-w-64 flex-1 font-mono text-xs sm:max-w-md" />
        <Button variant="secondary" onClick={() => copy("url", url)} disabled={!url}>
          {copied === "url" ? "Copied" : "Copy URL"}
        </Button>
      </div>
      {isLocal && (
        <p className="mt-2 text-xs text-muted-foreground">
          This is a local address. Claude and ChatGPT connect from their own servers, so they need the deployed URL (or a tunnel); Claude Code, Cursor and VS Code on this
          machine can use it as is.
        </p>
      )}

      <h3 className="mb-2 mt-6 text-sm font-semibold">Connect your assistant</h3>
      <div className="mb-4">
        <Segmented options={CLIENTS} value={client} onChange={setClient} />
      </div>

      <div className="rounded-md border p-4">
        {client === "claude" && (
          <Steps>
            <li>
              In Claude (web or desktop) open <B>Settings → Connectors</B> and choose <B>Add custom connector</B>. On a Team or Enterprise plan an owner adds it under{" "}
              <B>Admin settings → Connectors</B> first.
            </li>
            <li>
              Name it <B>PeopleHub</B>, paste the URL above and click <B>Add</B>.
            </li>
            <li>
              Click <B>Connect</B> and sign in with your PeopleHub account.
            </li>
            <li>In a new chat, turn the PeopleHub connector on from the tools menu and ask away.</li>
          </Steps>
        )}

        {client === "claude-code" && (
          <Steps>
            <li>
              Add the server (add <code className="font-mono text-xs">--scope user</code> to use it in every project):
              {snippet("cc", claudeCode)}
            </li>
            <li>
              Start <code className="font-mono text-xs">claude</code>, run <code className="font-mono text-xs">/mcp</code>, pick <B>peoplehub</B> and choose{" "}
              <B>Authenticate</B>. Your browser opens to sign in.
            </li>
          </Steps>
        )}

        {client === "chatgpt" && (
          <Steps>
            <li>
              In ChatGPT open <B>Settings → Apps &amp; Connectors → Advanced settings</B> and turn on <B>Developer mode</B> (on business plans an admin may need to allow
              it).
            </li>
            <li>
              Back in <B>Apps &amp; Connectors</B>, choose <B>Create</B>, name it <B>PeopleHub</B>, paste the URL above and set authentication to <B>OAuth</B>.
            </li>
            <li>Sign in with your PeopleHub account when prompted, then pick the connector from the tools menu in a chat.</li>
          </Steps>
        )}

        {client === "cursor" && (
          <Steps>
            <li>
              Open <B>Cursor Settings → MCP → Add new MCP server</B>, or put this in <code className="font-mono text-xs">~/.cursor/mcp.json</code> (all projects) or{" "}
              <code className="font-mono text-xs">.cursor/mcp.json</code> (one project):
              {snippet("cursor", cursorJson)}
            </li>
            <li>
              Click <B>Connect</B> (or <B>Needs login</B>) next to peoplehub and sign in.
            </li>
          </Steps>
        )}

        {client === "vscode" && (
          <Steps>
            <li>
              Add this to <code className="font-mono text-xs">.vscode/mcp.json</code> in your workspace, or run <B>MCP: Add Server…</B> from the Command Palette and choose{" "}
              <B>HTTP</B>:
              {snippet("vscode", vscodeJson)}
            </li>
            <li>
              Click <B>Start</B> above the server entry and allow the sign-in. Then use it from Copilot Chat in <B>Agent</B> mode.
            </li>
          </Steps>
        )}

        {client === "other" && (
          <Steps>
            <li>
              Add a <B>remote MCP server</B> using the <B>Streamable HTTP</B> transport with the URL above.
            </li>
            <li>
              Authentication is <B>OAuth 2.1</B>: the client discovers the sign-in from the server (protected-resource metadata), registers itself and opens the PeopleHub
              sign-in. No API key is needed.
            </li>
            <li>
              To try it by hand: <code className="font-mono text-xs">npx @modelcontextprotocol/inspector</code>, choose Streamable HTTP and paste the URL.
            </li>
          </Steps>
        )}
      </div>

      <div className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
        <div>
          <h3 className="mb-2 font-semibold">What it can do</h3>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {CAN_DO.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 font-semibold">Things to try</h3>
          <ul className="space-y-1 text-muted-foreground">
            {PROMPTS.map((p) => (
              <li key={p}>“{p}”</li>
            ))}
          </ul>
        </div>
      </div>

      <h3 className="mb-2 mt-6 text-sm font-semibold">Access and security</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>The assistant acts as the person who signed in, with their permissions: a manager&apos;s assistant can&apos;t do what only HR can.</li>
        <li>
          Only people whose role includes <B>Connect AI assistants (MCP)</B> can connect. Admins always can; turn it on for other roles in <B>Roles &amp; permissions</B>.
        </li>
        <li>It reads back lists before creating them and asks before deleting anything. Duplicates are skipped, so running a step twice is safe.</li>
        <li>An assistant can&apos;t send your location, so check-ins made through it count as remote work and go to HR for review. Check in from the PeopleHub app at the office.</li>
        <li>If you belong to several organizations, tell it which one to use.</li>
        <li>To disconnect, remove the connector (or server) in your assistant.</li>
      </ul>

      <h3 className="mb-2 mt-6 text-sm font-semibold">Troubleshooting</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          <B>“Your role … doesn&apos;t allow connecting an AI assistant”</B>: ask an admin to add the permission to your role.
        </li>
        <li>
          <B>Sign-in fails or the client can&apos;t register</B>: the PeopleHub administrator needs dynamic client registration turned on for OAuth applications.
        </li>
        <li>
          <B>Claude or ChatGPT can&apos;t reach the server</B>: use the public URL of your PeopleHub, not localhost.
        </li>
        <li>
          <B>A step is refused</B>: your role lacks that permission; the assistant tells you which, and an admin can grant it.
        </li>
      </ul>
    </Card>
  );
}
