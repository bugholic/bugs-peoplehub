import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = {
  id: string;
  userId: string;
  key: string;
  method: string;
  path: string;
  status: number | null;
  body: string | null;
  contentType: string | null;
  createdAt: Date;
};

const rows: Row[] = [];
let seq = 0;

vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ userId: "user_1", organizationId: "org_1" }) }));
vi.mock("@/lib/db", () => ({
  db: {
    idempotentRequest: {
      create: async ({ data }: { data: Pick<Row, "userId" | "key" | "method" | "path"> }) => {
        if (rows.some((r) => r.userId === data.userId && r.key === data.key)) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const row: Row = { id: `r${++seq}`, status: null, body: null, contentType: null, createdAt: new Date(), ...data };
        rows.push(row);
        return { id: row.id };
      },
      findFirst: async ({ where }: { where: { userId: string; key: string } }) =>
        rows.find((r) => r.userId === where.userId && r.key === where.key) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      deleteMany: async ({ where }: { where: { id?: string; status?: null } }) => {
        const before = rows.length;
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i];
          if (where.id && r.id !== where.id) continue;
          if (where.status === null && r.status !== null) continue;
          rows.splice(i, 1);
        }
        return { count: before - rows.length };
      },
    },
  },
}));

import { idempotent } from "@/lib/idempotency";
import { ApiError } from "@/lib/errors";

const KEY = "0b7c3f7e-1d2a-4c55-9a51-4d7b2f6e9c10";
const req = (method = "POST", path = "/api/leave/requests") => new Request(`http://localhost${path}`, { method });
const created = () => Response.json({ id: "leave_1" }, { status: 201 });

describe("idempotent()", () => {
  beforeEach(() => {
    rows.length = 0;
  });

  it("runs the handler once and replays the stored response on retry", async () => {
    const run = vi.fn(async () => created());
    const first = await idempotent(req(), KEY, run);
    const second = await idempotent(req(), KEY, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(await second.json()).toEqual({ id: "leave_1" });
  });

  it("releases the claim when the handler throws, so a retry runs again", async () => {
    const failing = vi.fn(async (): Promise<Response> => {
      throw new ApiError(400, "INSUFFICIENT_BALANCE", "Not enough balance");
    });
    await expect(idempotent(req(), KEY, failing)).rejects.toThrow("Not enough balance");
    expect(rows).toHaveLength(0);
    const run = vi.fn(async () => created());
    expect((await idempotent(req(), KEY, run)).status).toBe(201);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not store a 5xx response", async () => {
    await idempotent(req(), KEY, async () => new Response("boom", { status: 500 }));
    expect(rows).toHaveLength(0);
  });

  it("answers 409 IDEMPOTENCY_IN_PROGRESS while the first request is still running", async () => {
    rows.push({
      id: "r0", userId: "user_1", key: KEY, method: "POST", path: "/api/leave/requests",
      status: null, body: null, contentType: null, createdAt: new Date(),
    });
    await expect(idempotent(req(), KEY, async () => created())).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_IN_PROGRESS",
    });
  });

  it("takes over an abandoned claim", async () => {
    rows.push({
      id: "r0", userId: "user_1", key: KEY, method: "POST", path: "/api/leave/requests",
      status: null, body: null, contentType: null, createdAt: new Date(Date.now() - 5 * 60_000),
    });
    const run = vi.fn(async () => created());
    expect((await idempotent(req(), KEY, run)).status).toBe(201);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("rejects a key reused for another endpoint (422)", async () => {
    await idempotent(req(), KEY, async () => created());
    await expect(idempotent(req("POST", "/api/attendance/regularizations"), KEY, async () => created())).rejects.toMatchObject({
      status: 422,
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("rejects a malformed key (400)", async () => {
    await expect(idempotent(req(), "bad key!", async () => created())).rejects.toMatchObject({ status: 400 });
  });
});
