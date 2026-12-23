"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle, Field, Input } from "@/components/ui";

type Org = { name: string; empPrefix: string; createdAt: string };

/** Organization name (editable, shown in the organization switcher) plus read-only identity facts rendered below `children`. */
export function OrgProfileForm({ plan, children }: { plan: string; children?: ReactNode }) {
  const [org, setOrg] = useState<Org | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Org>("/api/organization/profile", { cache: "no-store" })
      .then((r) => {
        setOrg(r);
        setName(r.name);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const r = await apiFetch<Org>("/api/organization/profile", { method: "PATCH", body: JSON.stringify({ name }) });
      setOrg(r);
      setName(r.name);
      setMessage("Organization name saved. Reload to see it in the organization switcher.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card className="mb-6 max-w-3xl">
        <CardTitle>Organization details</CardTitle>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Organization name">
            <Input value={name} disabled={!org} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </Field>
          <Button type="submit" disabled={busy || !org || !name.trim() || name.trim() === org.name} className="h-11">
            {busy ? "Saving…" : "Save"}
          </Button>
        </form>
        {error && <div className="mt-4"><Alert>{error}</Alert></div>}
        {message && <div className="mt-4"><Alert kind="success">{message}</Alert></div>}
      </Card>

      {children}

      {org && (
        <Card className="max-w-3xl">
          <CardTitle>About</CardTitle>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Plan</dt>
              <dd className="font-medium">{plan}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Employee ID prefix</dt>
              <dd className="font-medium">{org.empPrefix}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="font-medium">{new Date(org.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</dd>
            </div>
          </dl>
        </Card>
      )}
    </>
  );
}
