/** Combined leave editor rules for the apply form. Pure: safe in client components (leave.ts imports the DB). */

export const MIN_PARTS = 2;
export const MAX_PARTS = 5;

/** `days` is the raw text of the input; "" = not filled in yet. */
export type PartDraft = { leaveTypeId: string; days: string };

type TypeBalance = { leaveTypeId: string; available: number | null };
type PreviewForParts = {
  days: number;
  suggestion: { parts: { leaveTypeId: string; days: number }[] } | null;
  balances: TypeBalance[];
};

/**
 * Rows the combined editor opens with: the server's suggested split when the chosen type falls
 * short, otherwise the chosen type for all but the last day and one other type for that day.
 * Without a preview, or with under two working days, the second row's days are left blank.
 */
export function initialParts(preview: PreviewForParts | null, leaveTypeId: string, typeIds: readonly string[]): PartDraft[] {
  const suggested = preview?.suggestion?.parts ?? [];
  if (suggested.length >= MIN_PARTS) {
    return suggested.slice(0, MAX_PARTS).map((p) => ({ leaveTypeId: p.leaveTypeId, days: String(p.days) }));
  }

  const balances: TypeBalance[] = preview?.balances ?? typeIds.map((id) => ({ leaveTypeId: id, available: null }));
  const others = balances.filter((b) => b.leaveTypeId !== leaveTypeId);
  // null = unpaid, so not limited by a balance.
  const other = others.find((b) => b.available === null || b.available >= 1) ?? others[0];
  const total = preview?.days ?? 0;
  if (total < MIN_PARTS) {
    return [{ leaveTypeId, days: "1" }, ...(other ? [{ leaveTypeId: other.leaveTypeId, days: "" }] : [])];
  }

  const available = balances.find((b) => b.leaveTypeId === leaveTypeId)?.available ?? Infinity;
  const own = Math.max(0, Math.min(Math.floor(available), total - 1));
  return [
    { leaveTypeId, days: own ? String(own) : "" },
    ...(other ? [{ leaveTypeId: other.leaveTypeId, days: String(total - own) }] : []),
  ];
}

export const partsTotal = (parts: readonly PartDraft[]) => parts.reduce((n, p) => n + (Number(p.days) || 0), 0);
