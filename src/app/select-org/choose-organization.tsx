"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { authClient, authError } from "@/lib/auth-client";

type Org = { id: string; name: string };

export function ChooseOrganization({ organizations, canCreate }: { organizations: Org[]; canCreate: boolean }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(call: () => Promise<{ error: { message?: string } | null }>) {
    setBusy(true);
    setError(null);
    const { error } = await call();
    if (!error) return window.location.assign("/dashboard");
    setError(authError(error));
    setBusy(false);
  }

  function create(e: FormEvent) {
    e.preventDefault();
    // The slug is replaced server-side (beforeCreateOrganization); the client type requires one.
    void run(() => authClient.organization.create({ name: name.trim(), slug: crypto.randomUUID() }));
  }

  return (
    <div className="mt-6 grid gap-3">
      {organizations.map((o) => (
        <Button
          key={o.id}
          type="button"
          variant="secondary"
          className="h-11 justify-start"
          disabled={busy}
          onClick={() => run(() => authClient.organization.setActive({ organizationId: o.id }))}
        >
          {o.name}
        </Button>
      ))}
      {!organizations.length && !canCreate && (
        <p className="text-sm text-foreground/80">You don&apos;t belong to an organization yet. Ask your admin to invite you.</p>
      )}
      {canCreate && (
        <form onSubmit={create} className="grid gap-3">
          <Field label="New organization name">
            <Input required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" className="h-11" disabled={busy}>Create organization</Button>
        </form>
      )}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
