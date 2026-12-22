"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle, Field, Select, Spinner } from "@/components/ui";
import { useConfirm } from "@/components/confirm-dialog";
import { formatDate, todayIso } from "@/lib/dates";
import { MONTH_NAMES, cycleLabel, cycleName, cycleRange, cycleYearOf } from "@/lib/year-cycle";

type CycleChange = { rowsUpdated: number; rowsCreated: number; grantChanges: number };

/**
 * The company's year cycle (Organization.yearStartMonth): January-December, April-March, ...
 * Leave balances, proration, carry-forward and holiday lists follow it (src/lib/year-cycle.ts).
 */
export function YearCycleSetting() {
  const router = useRouter();
  const [saved, setSaved] = useState<number | null>(null);
  const [value, setValue] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    apiFetch<{ yearStartMonth: number }>("/api/organization")
      .then((r) => {
        setSaved(r.yearStartMonth);
        setValue(r.yearStartMonth);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  // The cycle today would fall in under the chosen start month, to show what "this year" becomes.
  const year = cycleYearOf(todayIso(), value);
  const range = cycleRange(year, value);

  async function save() {
    if (saved === null) return;
    const ok = await confirm({
      title: `Switch the year cycle to ${cycleName(value)}?`,
      description: (
        <>
          Every leave balance is moved onto the new cycle: used days are recounted from approved leave by the date each one starts, and the
          prorated grant in each employee&apos;s joining year is recalculated (logged in their adjustment history as &quot;Year cycle change&quot;).
          Holiday lists, leave years and carry-forward follow the new cycle from now on. The current year becomes{" "}
          {`${cycleLabel(year, value)} (${formatDate(range.from)} – ${formatDate(range.to)})`}.
        </>
      ),
      confirmLabel: "Switch cycle",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const r = await apiFetch<{ yearStartMonth: number; cycleChange?: CycleChange }>("/api/organization", {
        method: "PATCH",
        body: JSON.stringify({ yearStartMonth: value }),
      });
      setSaved(r.yearStartMonth);
      setValue(r.yearStartMonth);
      const c = r.cycleChange;
      setMessage(
        `Year cycle set to ${cycleName(r.yearStartMonth)}.` +
          (c ? ` ${c.rowsUpdated} balance(s) updated, ${c.rowsCreated} created, ${c.grantChanges} joining-year grant(s) recalculated.` : ""),
      );
      // The app layout passes the cycle to every page (YearCycleScope): re-render it with the new one.
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardTitle>Year cycle</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        The 12 months your company counts a year over, for example January – December or April – March (financial year). Leave balances, joining-year
        proration, carry-forward and holiday lists all follow it.
      </p>
      {saved === null ? (
        error ? null : <Spinner />
      ) : (
        <>
          <div className="max-w-xs">
            <Field label="Year starts in">
              <Select value={value} onChange={(e) => setValue(Number(e.target.value))} disabled={busy} aria-label="Year starts in">
                {MONTH_NAMES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m} ({cycleName(i + 1)})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Current year: <span className="font-medium text-foreground">{cycleLabel(year, value)}</span> ({formatDate(range.from)} – {formatDate(range.to)})
          </p>
          <div className="mt-4 flex gap-2">
            <Button onClick={save} disabled={busy || value === saved}>
              {busy ? "Saving…" : "Save"}
            </Button>
            {value !== saved && (
              <Button variant="ghost" onClick={() => setValue(saved)} disabled={busy}>
                Reset
              </Button>
            )}
          </div>
        </>
      )}
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      {message && <div className="mt-4"><Alert kind="success">{message}</Alert></div>}
      {confirmDialog}
    </Card>
  );
}
