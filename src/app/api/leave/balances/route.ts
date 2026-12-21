import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession, route, assertCanViewEmployee, can } from "@/lib/authz";
import { getBalances } from "@/lib/leave";
import { parseQuery } from "@/lib/validators";
import { currentCycleYear, organizationYearStart } from "@/lib/timezone";
import { cycleLabel, cycleRange } from "@/lib/year-cycle";

const query = z.object({
  employeeId: z.string().min(1).optional(),
  // Cycle year (src/lib/year-cycle.ts): the year the organization's cycle starts in. Default: the current cycle.
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const GET = route(async (req) => {
  const session = await requireSession();
  const q = parseQuery(query, req);
  const employeeId = q.employeeId ?? session.employeeId;
  if (employeeId !== session.employeeId && !can(session, "leave.adjust_balances")) {
    await assertCanViewEmployee(session, employeeId, "leave");
  }
  const [startMonth, current] = await Promise.all([organizationYearStart(), currentCycleYear()]);
  const year = q.year ?? current;
  const balances = await getBalances(employeeId, year);
  // cycle: which dates this year covers and how to label it ("2026" or "2026–27").
  return NextResponse.json({ employeeId, year, cycle: { startMonth, label: cycleLabel(year, startMonth), ...cycleRange(year, startMonth), current }, balances });
});
