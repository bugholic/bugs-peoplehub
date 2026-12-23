"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Badge, Button, Field, Input, Spinner } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/confirm-dialog";

type OrgRef = { id: string; name: string; activeEmployees: number };
type Msg = { kind: "error" | "success"; text: string } | null;
type Admins = {
  admins: { userId: string; name: string; email: string; isOwner: boolean }[];
  invitations: { id: string; email: string; url: string }[];
};
type AssignResult = { outcome: "promoted" | "added" } | { outcome: "invited"; invitation: { emailSent: boolean } };

/** Lists an organization's admins; assigns one by email, removes one, or revokes a pending admin invitation. */
export function AdminsDialog({ org, onClose }: { org: OrgRef; onClose: () => void }) {
  const url = `/api/platform/organizations/${encodeURIComponent(org.id)}/admins`;
  const [data, setData] = useState<Admins | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<Admins>(url, { cache: "no-store" }));
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }, [url]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      const text = await action();
      await load();
      setMsg({ kind: "success", text });
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  function assign(e: FormEvent) {
    e.preventDefault();
    const address = email.trim();
    return run(async () => {
      const result = await apiFetch<AssignResult>(url, { method: "POST", body: JSON.stringify({ email: address }) });
      setEmail("");
      if (result.outcome === "invited") {
        return result.invitation.emailSent
          ? `${address} was invited. They become an admin when they accept.`
          : `${address} was invited, but the email couldn't be sent. Copy the invitation link below and share it.`;
      }
      return result.outcome === "promoted" ? `${address} is now an admin.` : `${address} was added to ${org.name} as an admin.`;
    });
  }

  async function remove(userId: string, name: string) {
    if (!(await confirm({ title: `Remove ${name} as admin?`, description: "They stay in the organization as a regular employee.", confirmLabel: "Remove admin", destructive: true }))) return;
    await run(async () => {
      await apiFetch(`${url}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" });
      return `${name} is no longer an admin.`;
    });
  }

  const revoke = (id: string, address: string) =>
    run(async () => {
      await apiFetch(`${url}?invitationId=${encodeURIComponent(id)}`, { method: "DELETE" });
      return `Invitation for ${address} revoked.`;
    });

  const copy = (link: string) =>
    navigator.clipboard.writeText(link).then(
      () => setMsg({ kind: "success", text: "Invitation link copied." }),
      () => setMsg({ kind: "error", text: "Couldn't copy the link." }),
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {confirmDialog}
        <DialogHeader>
          <DialogTitle>Admins of {org.name}</DialogTitle>
          <DialogDescription>Admins have full access to the organization. People without an account get an invitation by email.</DialogDescription>
        </DialogHeader>

        <form onSubmit={assign} className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <Field label="Email address">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
            </Field>
          </div>
          <Button type="submit" disabled={busy || !email.trim()}>
            Assign admin
          </Button>
        </form>

        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

        {!data ? (
          !msg && <Spinner />
        ) : data.admins.length + data.invitations.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">This organization has no admins yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl ring-1 ring-inset ring-border">
            {data.admins.map((a) => (
              <li key={a.userId} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{a.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{a.email}</p>
                </div>
                {a.isOwner ? (
                  <Badge status="ACTIVE">Owner</Badge>
                ) : (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove(a.userId, a.name)} aria-label={`Remove ${a.name} as admin`}>
                    Remove
                  </Button>
                )}
              </li>
            ))}
            {data.invitations.map((i) => (
              <li key={i.id} className="flex items-center gap-2 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{i.email}</p>
                  <p className="text-xs text-muted-foreground">Invitation pending</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => copy(i.url)} aria-label={`Copy invitation link for ${i.email}`}>
                  Copy link
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => revoke(i.id, i.email)} aria-label={`Revoke invitation for ${i.email}`}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Permanent deletion, enabled only once the organization's name is typed (the API checks it too). */
export function DeleteOrganizationDialog({ org, onClose, onDeleted }: { org: OrgRef; onClose: () => void; onDeleted: (message: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { filesDeleted } = await apiFetch<{ filesDeleted: boolean }>(`/api/platform/organizations/${encodeURIComponent(org.id)}`, {
        method: "DELETE",
        body: JSON.stringify({ confirmName: name }),
      });
      await onDeleted(`${org.name} was deleted.${filesDeleted ? "" : " Some of its stored files couldn't be removed; see the server log."}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Delete {org.name}?</DialogTitle>
          <DialogDescription>
            This permanently deletes the organization with its {org.activeEmployees} active employee{org.activeEmployees === 1 ? "" : "s"}, attendance, leave, policies, files and
            subscription history. It can&apos;t be undone. To only block access, deactivate the membership under Manage. Sign-in accounts are kept.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Field label={`Type "${org.name}" to confirm`}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
          </Field>
          {error && <Alert>{error}</Alert>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={busy || name.trim() !== org.name.trim()}>
              {busy ? "Deleting…" : "Delete organization"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
