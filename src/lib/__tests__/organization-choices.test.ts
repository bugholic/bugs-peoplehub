import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  identity: null as Record<string, unknown> | null,
  joined: [] as string[],
  members: [] as unknown[],
  invitations: [] as unknown[],
}));

vi.mock("../request-auth", () => ({ getRequestIdentity: async () => state.identity }));
vi.mock("../domain-join", () => ({ joinOrganizationsByEmailDomain: async () => state.joined }));
vi.mock("../db", () => ({
  db: {},
  runAsOrganization: vi.fn(),
  dbUnscoped: { member: { findMany: async () => state.members }, invitation: { findMany: async () => state.invitations } },
}));

import { POST } from "@/app/api/me/organizations/route";

const call = () => POST(new Request("http://localhost/api/me/organizations", { method: "POST" }), {});

describe("POST /api/me/organizations", () => {
  beforeEach(() => Object.assign(state, { identity: null, joined: [], members: [], invitations: [] }));

  it("answers 401 when signed out", async () => {
    expect((await call()).status).toBe(401);
  });

  it("lists memberships and invitations without an active organization", async () => {
    Object.assign(state, {
      identity: { userId: "u1", organizationId: null, orgRole: null, user: { id: "u1", email: "a@x.test" } },
      joined: ["o2"],
      members: [
        { role: "owner", organization: { id: "o1", name: "One" } },
        { role: "member", organization: { id: "o2", name: "Two" } },
      ],
      invitations: [{ id: "i1", organization: { name: "Three" } }],
    });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      organizations: [
        { id: "o1", name: "One", role: "ADMIN" },
        { id: "o2", name: "Two", role: "EMPLOYEE" },
      ],
      invitations: [{ id: "i1", organizationName: "Three" }],
      joined: ["o2"],
    });
  });
});
