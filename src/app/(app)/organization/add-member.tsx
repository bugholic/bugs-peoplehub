"use client";

import { useEffect, useState, type FormEvent } from "react";
import { UserPlus } from "lucide-react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Avatar, Button, Card, CardTitle, Field, Input, Select } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Candidate = { id: string; name: string; email: string };
type Invitation = { id: string; email: string; role: string; url: string | null };
type Msg = { kind: "error" | "success"; text: string } | null;

/** Company email domain + "Add a member": people on the domain can be added directly; anyone else gets an email invite. */
export function AddMember({ canAddAdmin }: { canAddAdmin: boolean }) {
  const [domain, setDomain] = useState<string | null | undefined>(undefined);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [pending, setPending] = useState<Invitation[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  // Bumped after an add or revoke so the candidates and pending invitations are fetched again.
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((n) => n + 1);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ emailDomain: string | null; users: Candidate[] }>("/api/organization/members/candidates", { cache: "no-store" })
      .then((r) => {
        if (cancelled) return;
        setDomain(r.emailDomain);
        setCandidates(r.users);
      })
      .catch(() => {
        if (cancelled) return;
        setDomain(null);
        setCandidates([]);
      });
    apiFetch<{ invitations: Invitation[] }>("/api/organization/invitations", { cache: "no-store" })
      .then((r) => {
        if (!cancelled) setPending(r.invitations);
      })
      .catch(() => {
        if (!cancelled) setPending([]);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function revoke(id: string) {
    try {
      await apiFetch(`/api/organization/invitations?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      refresh();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  return (
    <>
      <Card className="mb-6 max-w-3xl">
        <CardTitle
          action={
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(true)}>
              <UserPlus /> Invite member
            </Button>
          }
        >
          Add a member
        </CardTitle>
        <p className="mb-4 text-sm text-foreground/80">
          People who already signed up with an address on your company email domain can be added right away. Anyone else gets an invitation link by email.
        </p>

        {domain && candidates.length > 0 ? (
          <>
            <p className="mb-2 text-sm font-medium">People from @{domain}</p>
            <ul className="divide-y divide-border">
              {candidates.map((c) => (
                <CandidateRow
                  key={c.id}
                  candidate={c}
                  canAddAdmin={canAddAdmin}
                  onAdded={() => {
                    setMsg({ kind: "success", text: `${c.name} (${c.email}) was added to your organization.` });
                    refresh();
                  }}
                />
              ))}
            </ul>
          </>
        ) : domain ? (
          <p className="text-sm text-muted-foreground">Everyone on @{domain} is already a member.</p>
        ) : domain === null ? (
          <p className="text-sm text-muted-foreground">Set a company email domain below to add existing users directly, or invite someone by email.</p>
        ) : null}

        {msg && (
          <div className="mt-4">
            <Alert kind={msg.kind}>{msg.text}</Alert>
          </div>
        )}

        {pending.length > 0 && (
          <div className="mt-6">
            <p className="mb-2 text-sm font-medium">Pending invitations</p>
            <ul className="divide-y divide-border text-sm">
              {pending.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">
                    {i.email} <span className="text-muted-foreground">· {i.role}</span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {i.url && (
                      <Button type="button" variant="secondary" size="sm" onClick={() => navigator.clipboard.writeText(i.url!)}>
                        Copy link
                      </Button>
                    )}
                    <Button type="button" variant="secondary" size="sm" onClick={() => revoke(i.id)}>
                      Revoke
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <EmailDomainSetting onSaved={refresh} />

      <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} canAddAdmin={canAddAdmin} onInvited={refresh} />
    </>
  );
}

function CandidateRow({ candidate, canAddAdmin, onAdded }: { candidate: Candidate; canAddAdmin: boolean; onAdded: () => void }) {
  const [role, setRole] = useState("EMPLOYEE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/organization/members", { method: "POST", body: JSON.stringify({ email: candidate.email, role }) });
      onAdded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <Avatar name={candidate.name} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{candidate.name}</p>
        <p className="truncate text-xs text-muted-foreground">{candidate.email}</p>
      </div>
      <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-32" aria-label={`Role for ${candidate.name}`}>
        <option value="EMPLOYEE">Employee</option>
        <option value="MANAGER">Manager</option>
        {canAddAdmin && <option value="ADMIN">Admin</option>}
      </Select>
      <Button type="button" size="sm" disabled={busy} onClick={add}>
        {busy ? "Adding…" : "Add"}
      </Button>
      {error && <p className="w-full text-xs text-destructive">{error}</p>}
    </li>
  );
}

/** Email invitation: the invitee gets a link, and accepting it joins them to this organization (no organization is created). */
function InviteMemberDialog({
  open,
  onOpenChange,
  canAddAdmin,
  onInvited,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canAddAdmin: boolean;
  onInvited: () => void;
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
      const inv = await apiFetch<Invitation & { emailSent: boolean }>("/api/organization/invitations", { method: "POST", body: JSON.stringify({ email, role }) });
      setMsg(
        inv.emailSent
          ? { kind: "success", text: `Invitation sent to ${inv.email}. They join your organization when they open the link.` }
          : { kind: "error", text: `${inv.email} is invited, but the email didn't send. Copy the link from Pending invitations.` },
      );
      setEmail("");
      onInvited();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setMsg(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite a member</DialogTitle>
          <DialogDescription>
            Sends an invitation link by email. Whoever opens it signs up (or signs in) and is added to this organization with the role you pick, without creating
            an organization of their own.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          <Field label="Email">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" autoFocus />
          </Field>
          <Field label="Role">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="EMPLOYEE">Employee</option>
              <option value="MANAGER">Manager</option>
              {canAddAdmin && <option value="ADMIN">Admin</option>}
            </Select>
          </Field>
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <DialogFooter className="mt-1">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button type="submit" disabled={busy || !email.trim()}>
              {busy ? "Inviting…" : "Send invite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
