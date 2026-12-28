import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { diffFields, diffList } from "../activity";

const API = path.resolve(__dirname, "../../app/api");

/** Mutating handlers that record nothing themselves, and why. */
const EXEMPT: Record<string, string> = {
  "auth/[...all] GET, POST": "Better Auth: recorded by the hooks in src/lib/auth.ts",
  "calendar/preference PUT": "a personal display preference",
  "me/organizations POST": "a read that may join by email domain, recorded in src/lib/domain-join.ts",
  "notifications/read POST": "marks your own notifications as read",
  "me/push-devices POST": "registers your own phone for push notifications",
  "mcp": "tools call the other routes, which record",
  "platform/organizations/[organizationId] DELETE": "deletes the organization, its log included",
  "platform/plans POST": "plans belong to the platform, not to an organization",
  "platform/plans/[id] PATCH": "plans belong to the platform, not to an organization",
  "platform/plans/[id] DELETE": "plans belong to the platform, not to an organization",
};

it("every mutating API handler records activity or is exempt", () => {
  const missing: string[] = [];
  let checked = 0;
  for (const file of readdirSync(API, { recursive: true, encoding: "utf8" })) {
    if (path.basename(file) !== "route.ts") continue;
    const name = path.dirname(file).replaceAll("\\", "/");
    const source = readFileSync(path.join(API, file), "utf8");
    // Each handler's own source, up to the next export.
    for (const part of source.split(/^export /m).slice(1)) {
      const method = /^(?:const|async function|function) (POST|PUT|PATCH|DELETE)\b/.exec(part)?.[1];
      if (!method) continue;
      checked++;
      if (!/\b(logActivity|logChanges|logPlatformActivity|log)\(/.test(part) && !EXEMPT[`${name} ${method}`]) missing.push(`${name} ${method}`);
    }
  }
  expect(checked).toBeGreaterThan(50);
  expect(missing).toEqual([]);
});

it("diffFields reports only what changed, formatted for display", () => {
  const labels = { name: "Name", active: "Active", joined: "Joined", note: "Note" };
  expect(
    diffFields(
      labels,
      { name: "A", active: true, joined: new Date("2026-01-02T00:00:00Z"), note: null },
      { name: "B", active: false, joined: new Date("2026-01-02T00:00:00Z"), note: "" },
    ),
  ).toEqual([
    { field: "Name", from: "A", to: "B" },
    { field: "Active", from: "Yes", to: "No" },
  ]);
  expect(diffList("Permissions", ["a", "b"], ["b", "c"])).toEqual([
    { field: "Permissions added", from: null, to: "c" },
    { field: "Permissions removed", from: "a", to: null },
  ]);
});
