import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_year_cycle";
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ organizationId: ORG }) }));

import { db, dbUnscoped } from "../db";
import { applyLeave, approveLeave, getBalances, listAdjustments, previewLeave, rebalanceForCycleChange } from "../leave";
import { parseIsoDate, todayIso } from "../dates";

// A past cycle, so the dates are fixed whatever today is (balances may be read for any past year).
const P = Number(todayIso().slice(0, 4)) - 2;

/** First Monday on or after an ISO date. */
function mondayFrom(iso: string) {
  const d = parseIsoDate(iso);
  return new Date(d.getTime() + ((8 - d.getUTCDay()) % 7) * 86_400_000).toISOString().slice(0, 10);
}

async function setStart(yearStartMonth: number) {
  await dbUnscoped.organization.update({ where: { id: ORG }, data: { yearStartMonth } });
}

async function cleanup() {
  const where = { organizationId: ORG };
  await dbUnscoped.leaveBalanceAdjustment.deleteMany({ where });
  await dbUnscoped.leaveRequest.deleteMany({ where });
  await dbUnscoped.leaveBalance.deleteMany({ where });
  await dbUnscoped.employee.deleteMany({ where });
  await dbUnscoped.leaveType.deleteMany({ where });
  await dbUnscoped.organization.deleteMany({ where: { id: ORG } });
}

// Needs a real Postgres (DATABASE_URL) with the year_cycle migration; skipped otherwise.
describe.skipIf(!process.env.DATABASE_URL)("year cycle (Organization.yearStartMonth, against the DB)", () => {
  let cl: string;
  let joiner: string; // joined 15 Dec of cycle P
  let hr: string;
  const febLeave = mondayFrom(`${P + 1}-02-01`);

  beforeAll(async () => {
    await cleanup();
    await dbUnscoped.organization.create({ data: { id: ORG, slug: ORG, name: "Cycle test", empPrefix: "CY" } });
    cl = (await db.leaveType.create({ data: { name: "Casual", code: "CL", annualQuota: 12 } })).id;
    const mk = (n: string, joinDate: string) =>
      db.employee.create({ data: { empCode: n, firstName: n, lastName: "T", email: `${n}@cycle.test`, joinDate: parseIsoDate(joinDate) } });
    joiner = (await mk("CY1", `${P}-12-15`)).id;
    hr = (await mk("CY2", `${P - 5}-01-01`)).id;
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  const casual = async (year: number) => (await getBalances(joiner, year)).find((b) => b.leaveTypeId === cl)!;

  it("defaults to January-December: a 15 Dec join gets one month and February leave counts in the next year", async () => {
    expect((await casual(P)).annualGrant).toBe(1);
    const req = await applyLeave(joiner, { leaveTypeId: cl, fromDate: febLeave, toDate: febLeave, dayPart: "FULL", reason: "test" });
    await approveLeave(req.id, hr);
    expect((await casual(P + 1)).used).toBe(1);
    expect((await casual(P)).used).toBe(0);
  });

  it("switching to April-March moves used days to the cycle they fall in and re-prorates the joining year", async () => {
    await setStart(4);
    const r = await rebalanceForCycleChange(1, 4, hr);
    expect(r.grantChanges).toBe(1);

    const joinCycle = await casual(P); // Apr P - Mar P+1
    expect(joinCycle.annualGrant).toBe(4); // Dec, Jan, Feb, Mar
    expect(joinCycle.used).toBe(1); // the February leave belongs to the cycle that started in April P
    expect((await casual(P + 1)).used).toBe(0);
    expect((await casual(P + 1)).annualGrant).toBe(12);

    const [entry] = (await listAdjustments(joiner, P)).filter((a) => a.kind === "CYCLE_CHANGE");
    expect(entry).toMatchObject({ days: 3, createdBy: { id: hr } });
    expect(entry.reason).toContain("April – March");
  });

  it("lets a leave cross 31 December but not 31 March", async () => {
    const over31Dec = await previewLeave(joiner, { leaveTypeId: cl, fromDate: `${P + 1}-12-29`, toDate: `${P + 2}-01-02`, dayPart: "FULL" });
    expect(over31Dec.days).toBeGreaterThan(0);
    await expect(
      previewLeave(joiner, { leaveTypeId: cl, fromDate: `${P + 1}-03-30`, toDate: `${P + 1}-04-02`, dayPart: "FULL" }),
    ).rejects.toMatchObject({ code: "CROSS_YEAR" });
  });

  it("switching back restores calendar-year balances", async () => {
    await setStart(1);
    await rebalanceForCycleChange(4, 1, hr);
    expect((await casual(P)).annualGrant).toBe(1);
    expect((await casual(P)).used).toBe(0);
    expect((await casual(P + 1)).used).toBe(1);
  });
});
