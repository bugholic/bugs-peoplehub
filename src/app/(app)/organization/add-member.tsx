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
      <InviteMember canAddAdmin={canAddAdmin} />
      <EmailDomainSetting onSaved={refresh} />
      <AddExistingUser canAddAdmin={canAddAdmin} domain={domain} candidates={candidates} onAdded={refresh} />
    </>
  );
}

type Invitation = { id: string; email: string; role: string; url: string | null };

/** Clerk organization invitation: the invitee gets a link, and accepting it joins them to this organization (no organization is created). */
function InviteMember({ canAddAdmin }: { canAddAdmin: boolean }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("EMPLOYEE");
  const [pending, setPending] = useState<Invitation[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    apiFetch<{ invitations: Invitation[] }>("/api/organization/invitations", { cache: "no-store" })
      .then((r) => setPending(r.invitations))
      .catch(() => setPending([]));
  }, [reload]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const inv = await apiFetch<Invitation>("/api/organization/invitations", { method: "POST", body: JSON.stringify({ email, role }) });
      setMsg({ kind: "success", text: `Invitation sent to ${inv.email}. They join your organization when they open the link.` });
      setEmail("");
      setReload((n) => n + 1);
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await apiFetch(`/api/organization/invitations?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      setReload((n) => n + 1);
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  return (
    <Card className="mb-6 max-w-3xl">
      <CardTitle>Invite a member</CardTitle>
      <p className="mb-4 text-sm text-foreground/80">
        Sends an invitation link by email. Whoever opens it signs up (or signs in) and is added to this organization with the role you pick, without
        creating an organization of their own.
      </p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="EMPLOYEE">Employee</option>
            <option value="MANAGER">Manager</option>
            {canAddAdmin && <option value="ADMIN">Admin</option>}
          </Select>
        </Field>
        <Button type="submit" disabled={busy || !email.trim()} className="h-11">
          {busy ? "Inviting…" : "Invite"}
        </Button>
      </form>
      {msg && (
        <div className="mt-4">
          <Alert kind={msg.kind}>{msg.text}</Alert>
        </div>
      )}
      {pending.length > 0 && (
        <ul className="mt-4 divide-y divide-border text-sm">
          {pending.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate">
                {i.email} <span className="text-muted-foreground">· {i.role.replace("org:", "")}</span>
              </span>
              <span className="flex shrink-0 gap-2">
                {i.url && (
                  <Button type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(i.url!)}>
                    Copy link
                  </Button>
                )}
                <Button type="button" variant="secondary" onClick={() => revoke(i.id)}>
                  Revoke
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
      setMsg({ kind: "success", text: `${email} was added to your organization.` });
      setEmail("");
      onAdded();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6 max-w-3xl">
      <CardTitle>Add an existing user</CardTitle>
      <p className="mb-4 text-sm text-foreground/80">
        For people who have already signed up with an address on your company email domain. No email is sent; they can open the app right away.
        {!domain && " Set a company email domain above to choose from your colleagues' accounts."}
      </p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
        <Field label={domain ? `People from @${domain}` : "Person"}>
          <Select value={email} onChange={(e) => setEmail(e.target.value)} disabled={!domain || !candidates.length}>
            <option value="">
              {!domain ? "Set the company email domain first" : candidates.length ? "Select a person…" : "Everyone on this domain is already a member"}
            </option>
            {candidates.map((c) => (
              <option key={c.id} value={c.email}>
                {c.name} ({c.email})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="EMPLOYEE">Employee</option>
            <option value="MANAGER">Manager</option>
            {canAddAdmin && <option value="ADMIN">Admin</option>}
          </Select>
        </Field>
        <Button type="submit" disabled={busy || !email} className="h-11">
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
