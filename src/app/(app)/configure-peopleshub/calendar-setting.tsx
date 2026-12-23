"use client";

import { useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Card, CardTitle, Spinner } from "@/components/ui";
import { Switch } from "@/components/ui/switch";

/**
 * Org-wide switch for the optional Google Calendar card on the home screen (`Organization.calendarEnabled`,
 * src/lib/calendar.ts). Saves on toggle.
 */
export function CalendarSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ calendarEnabled: boolean }>("/api/organization")
      .then((r) => setEnabled(r.calendarEnabled))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    setEnabled(next);
    try {
      const r = await apiFetch<{ calendarEnabled: boolean }>("/api/organization", { method: "PATCH", body: JSON.stringify({ calendarEnabled: next }) });
      setEnabled(r.calendarEnabled);
    } catch (err) {
      setEnabled(!next);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardTitle>Google Calendar</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        Lets employees show their upcoming meetings on the home screen. Each person still chooses for themselves and grants read-only access in Google; nothing is
        stored. Turning it off hides the card for everyone and stops all calendar reads. People who had opted in don&apos;t have to opt in again if you turn it back on.
      </p>
      {enabled === null ? (
        error ? null : <Spinner />
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={enabled} disabled={busy} onCheckedChange={toggle} />
          Allow employees to show their Google Calendar
        </label>
      )}
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
    </Card>
  );
}
