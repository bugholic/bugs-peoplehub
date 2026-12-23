import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  bearer: "token" as string | null,
  claims: null as Record<string, unknown> | null, // null = verifyToken rejects the token
  localUser: null as Record<string, unknown> | null,
  member: null as { role: string } | null,
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers(state.bearer ? { authorization: `Bearer ${state.bearer}` } : {}) }));
vi.mock("@clerk/backend", () => ({
  // Like the real one: resolves to the claims themselves and throws on a bad token.
  verifyToken: async () => {
    if (!state.claims) throw new Error("invalid token");
    return state.claims;
  },
}));
vi.mock("../auth", () => ({ auth: { api: { getSession: async () => null } } }));
vi.mock("../prisma", () => ({
  dbUnscoped: { user: { findUnique: async () => state.localUser }, member: { findFirst: async () => state.member } },
}));

import { getRequestIdentity } from "../request-auth";

describe("mobile bearer bridge", () => {
  beforeEach(() => {
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_x");
    Object.assign(state, { bearer: "token", claims: null, localUser: null, member: null });
  });

  const imported = { id: "user_1", email: "a@x.test", name: "Ada L", emailVerified: true, image: null };

  it("reads the organization from a v2 session token, with our membership role", async () => {
    Object.assign(state, { claims: { sub: "user_1", o: { id: "org_1", rol: "member" } }, localUser: imported, member: { role: "manager" } });
    expect(await getRequestIdentity()).toMatchObject({ source: "mobile", userId: "user_1", organizationId: "org_1", orgRole: "manager" });
  });

  it("reads v1 claims for a user we haven't imported", async () => {
    state.claims = { sub: "user_2", org_id: "org_1", org_role: "org:admin" };
    expect(await getRequestIdentity()).toMatchObject({ organizationId: "org_1", orgRole: "org:admin", user: null });
  });

  it("drops the organization once the person is removed on the web", async () => {
    Object.assign(state, { claims: { sub: "user_1", o: { id: "org_1", rol: "admin" } }, localUser: imported });
    expect(await getRequestIdentity()).toMatchObject({ userId: "user_1", organizationId: null, orgRole: null });
  });

  it("is signed out for an invalid token or none", async () => {
    expect(await getRequestIdentity()).toBeNull();
    state.bearer = null;
    expect(await getRequestIdentity()).toBeNull();
  });
});
