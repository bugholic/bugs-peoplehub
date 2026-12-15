"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle, Field, Input, Select } from "@/components/ui";

type Candidate = { id: string; name: string; email: string };
type Msg = { kind: "error" | "success"; text: string } | null;

/** Company email domain + "Add an existing user", which lists people on that domain who aren't members yet. */
export function AddMember({ canAddAdmin }: { canAddAdmin: boolean }) {
  const [domain, setDomain] = useState<string | null | undefined>(undefined);
  const [candidates, setCandidates] = useState<Candidate[]>([]);

  // Bumped after a save or an add so the candidate list is fetched again.
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((n) => n + 1);

  useEffect(() => {
    apiFetch<{ emailDomain: string | null; users: Candidate[] }>("/api/organization/members/candidates", { cache: "no-store" })
      .then((r) => {
        setDomain(r.emailDomain);
        setCandidates(r.users);
      })
      .catch(() => {
        setDomain(null);
        setCandidates([]);
      });
  }, [reload]);

  return (
    <>
      <EmailDomainSetting onSaved={refresh} />
      <AddExistingUser canAddAdmin={canAddAdmin} domain={domain} candidates={candidates} onAdded={refresh} />
    </>
  );
}

function EmailDomainSetting({ onSaved }: { onSaved: () => void }) {
  const [state, setState] = useState<{ emailDomain: string | null; canEdit: boolean; ownDomains: string[] } | null>(null);
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ emailDomain: string | null; canEdit: boolean; ownDomains: string[] }>("/api/organization/domain")
      .then((r) => {
        setState(r);
        setValue(r.emailDomain ?? r.ownDomains[0] ?? "");
      })
      .catch((e) => setMsg({ kind: "error", text: errorMessage(e) }));
  }, []);

  async function save(emailDomain: string | null) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await apiFetch<{ emailDomain: string | null }>("/api/organization/domain", { method: "PUT", body: JSON.stringify({ emailDomain }) });
      setState((s) => (s ? { ...s, emailDomain: r.emailDomain } : s));
      setValue(r.emailDomain ?? "");
      setMsg({ kind: "success", text: r.emailDomain ? `People who sign in with an @${r.emailDomain} address now join automatically.` : "Automatic joining is off." });
      onSaved();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  if (!state) return msg ? <div className="mb-6 max-w-3xl"><Alert>{msg.text}</Alert></div> : null;

  return (
    <Card className="mb-6 max-w-3xl">
      <CardTitle>Company email domain</CardTitle>
      <p className="mb-4 text-sm text-foreground/80">
        Anyone who signs in with a verified address on this domain is added to this organization as an Employee, with no invitation needed. You can only use a
        domain you have a verified email address on.
      </p>
      {state.canEdit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(value);
          }}
          className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
        >
          <Field label="Domain">
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="acme.com" />
          </Field>
          <Button type="submit" disabled={busy || !value.trim()} className="h-11">
            {busy ? "Saving…" : "Save"}
          </Button>
          {state.emailDomain && (
            <Button type="button" variant="secondary" disabled={busy} className="h-11" onClick={() => save(null)}>
              Turn off
            </Button>
          )}
        </form>
      ) : (
        <p className="text-sm">{state.emailDomain ? <>Joining automatically: <strong>@{state.emailDomain}</strong></> : "Not set. An organization admin can set it."}</p>
      )}
      {msg && (
        <div className="mt-4">
          <Alert kind={msg.kind}>{msg.text}</Alert>
        </div>
      )}
    </Card>
  );
}

function AddExistingUser({
  canAddAdmin,
  domain,
  candidates,
  onAdded,
}: {
  canAddAdmin: boolean;
  domain: string | null | undefined;
  candidates: Candidate[];
  onAdded: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("EMPLOYEE");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      await apiFetch("/api/organization/members", { method: "POST", body: JSON.stringify({ email, role }) });
      setMsg({ kind: "success", text: `${email} was added. They'll appear in Members below.` });
      setEmail("");
      onAdded();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const picked = candidates.some((c) => c.email === email) ? email : "";

  return (
    <Card className="mb-6 max-w-3xl">
      <CardTitle>Add an existing user</CardTitle>
      <p className="mb-4 text-sm text-foreground/80">
        For people who have already signed up. No email is sent; they can open the app right away.
        {domain === null && " Set a company email domain above to pick from your colleagues' accounts."}
      </p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
        {domain && (
          <div className="sm:col-span-3">
            <Field label={`People from @${domain}`}>
              <Select value={picked} onChange={(e) => setEmail(e.target.value)} disabled={!candidates.length}>
                <option value="">{candidates.length ? "Select a person…" : "Everyone on this domain is already a member"}</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.email}>
                    {c.name} ({c.email})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <Field label={domain ? "Or enter an email" : "Email"}>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={domain ? `person@${domain}` : "person@company.com"} />
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="EMPLOYEE">Employee</option>
            <option value="MANAGER">Manager</option>
            {canAddAdmin && <option value="ADMIN">Admin</option>}
          </Select>
        </Field>
        <Button type="submit" disabled={busy} className="h-11">
          {busy ? "Adding…" : "Add"}
        </Button>
      </form>
      {msg && (
        <div className="mt-4">
          <Alert kind={msg.kind}>{msg.text}</Alert>
        </div>
      )}
    </Card>
  );
}
