"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { apiFetch, errorMessage, invalidateApiCache } from "@/lib/api-client";
import { PLAN_MODULES, type ModuleKey } from "@/lib/plans";
import { Alert, Badge, Button, Card, CardTitle, EmptyState, Field, Input, Select, Spinner, Table, Tabs, cx } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/confirm-dialog";
import { AdminsDialog, DeleteOrganizationDialog } from "./organization-dialogs";

type Plan = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  durationDays: number;
  modules: ModuleKey[];
  maxEmployees: number | null;
  active: boolean;
  sortOrder: number;
  subscriptionCount: number;
};

type Subscription = {
  id: string;
  organizationId: string;
  planId: string;
  planName: string;
  planSlug: string;
  price: string;
  currency: string;
  durationDays: number;
  status: "ACTIVE" | "DEACTIVATED";
  active: boolean;
  startsAt: string;
  expiresAt: string | null;
  paymentReference: string | null;
  notes: string | null;
  modules: ModuleKey[];
  maxEmployees: number | null;
};

type Org = { id: string; name: string; createdAt: string; activeEmployees: number; subscription: Subscription | null };
type Stats = {
  organizations: number;
  active: number;
  deactivated: number;
  expired: number;
  trial: number;
  expiringSoon: number;
  mrr: number;
};
type Overview = { stats: Stats; plans: Plan[]; organizations: Org[] };
type Msg = { kind: "error" | "success"; text: string } | null;

const TABS = ["Organizations", "Plans"] as const;

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const money = (amount: string | number, currency: string) => {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(amount));
  } catch {
    return `${currency} ${Number(amount).toLocaleString()}`;
  }
};

function statusLabel(o: Org): { status: string; label: string } {
  const s = o.subscription;
  if (!s) return { status: "INACTIVE", label: "No subscription" };
  if (s.status === "DEACTIVATED") return { status: "REJECTED", label: "Deactivated" };
  if (!s.active) return { status: "PENDING", label: "Expired" };
  if (s.planSlug === "trial") return { status: "LEAVE", label: "Trial" };
  return { status: "ACTIVE", label: "Active" };
}

export function PlatformConsole() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Organizations");
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [managing, setManaging] = useState<Org | null>(null);
  const [adminsOf, setAdminsOf] = useState<Org | null>(null);
  const [deleting, setDeleting] = useState<Org | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<Overview>("/api/platform/overview", { cache: "no-store" }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return data.organizations;
    return data.organizations.filter((o) => [o.name, o.id, o.subscription?.planName ?? ""].some((v) => v.toLowerCase().includes(needle)));
  }, [data, q]);

  if (!data) return error ? <Alert>{error}</Alert> : <Spinner />;

  return (
    <div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Alert kind="success">{notice}</Alert>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Stat label="Organizations" value={data.stats.organizations} />
        <Stat label="Active" value={data.stats.active} tone="text-emerald-600 dark:text-emerald-400" />
        <Stat label="Trials" value={data.stats.trial} />
        <Stat label="Expired" value={data.stats.expired} tone="text-amber-600 dark:text-amber-400" />
        <Stat label="Deactivated" value={data.stats.deactivated} tone="text-rose-600 dark:text-rose-400" />
        <Stat label="Expiring in 7 days" value={data.stats.expiringSoon} tone="text-amber-600 dark:text-amber-400" />
        <Stat label="Monthly revenue" value={money(data.stats.mrr, "INR")} />
      </div>

      {tab === "Organizations" ? (
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Input placeholder="Search organizations, plans or ids" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-full max-w-sm" aria-label="Search organizations" />
            <p className="text-[13px] text-muted-foreground">{filtered.length} of {data.organizations.length} organizations</p>
          </div>
          {filtered.length === 0 ? (
            <EmptyState hint="Organizations appear here as soon as they are created.">No organizations match</EmptyState>
          ) : (
            <Table head={["Organization", "Plan", "Status", "Renews / expires", "Employees", ""]} minWidth={980}>
              {filtered.map((o) => {
                const badge = statusLabel(o);
                return (
                  <tr key={o.id}>
                    <td className="px-5 py-3">
                      <p className="font-medium text-foreground">{o.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{o.id}</p>
                    </td>
                    <td className="px-5 py-3 text-foreground/80">{o.subscription?.planName ?? <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-5 py-3">
                      <Badge status={badge.status}>{badge.label}</Badge>
                    </td>
                    <td className="px-5 py-3 text-foreground/80">{fmtDate(o.subscription?.expiresAt ?? null)}</td>
                    <td className="px-5 py-3 tabular-nums text-foreground/80">
                      {o.activeEmployees}
                      {o.subscription?.maxEmployees != null && <span className="text-muted-foreground"> / {o.subscription.maxEmployees}</span>}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setManaging(o)}>
                          Manage
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setAdminsOf(o)}>
                          Admins
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 dark:text-rose-400"
                          onClick={() => setDeleting(o)}
                          disabled={o.subscription?.active === true}
                          title={o.subscription?.active ? "Deactivate the membership before deleting this organization" : undefined}
                          aria-label={`Delete ${o.name}`}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </div>
      ) : (
        <PlansTab plans={data.plans} onChanged={load} />
      )}

      {managing && (
        <SubscriptionDialog
          org={managing}
          plans={data.plans}
          onClose={() => setManaging(null)}
          onSaved={async (text) => {
            setManaging(null);
            setNotice(text);
            invalidateApiCache();
            await load();
          }}
        />
      )}
      {adminsOf && <AdminsDialog org={adminsOf} onClose={() => setAdminsOf(null)} />}
      {deleting && (
        <DeleteOrganizationDialog
          org={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={async (text) => {
            setDeleting(null);
            setNotice(text);
            await load();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string | number; tone?: string }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cx("mt-1 text-xl font-semibold tabular-nums", tone)}>{value}</p>
    </Card>
  );
}

/* ------------------------------------------------------------------ Subscription dialog */

type Action = "activate" | "renew" | "extend" | "change_plan" | "deactivate" | "reactivate";
type Event = {
  id: string;
  type: string;
  amount: string | null;
  currency: string | null;
  paymentReference: string | null;
  notes: string | null;
  actorEmail: string;
  createdAt: string;
  toExpiresAt: string | null;
};

function SubscriptionDialog({
  org,
  plans,
  onClose,
  onSaved,
}: {
  org: Org;
  plans: Plan[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [planId, setPlanId] = useState(org.subscription?.planId ?? plans[0]?.id ?? "");
  const [action, setAction] = useState<Action>(org.subscription ? (org.subscription.status === "DEACTIVATED" ? "reactivate" : "renew") : "activate");
  const [days, setDays] = useState("15");
  const [amount, setAmount] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    let alive = true;
    apiFetch<{ events: Event[] }>(`/api/platform/subscriptions/${org.id}`, { cache: "no-store" })
      .then((r) => alive && setEvents(r.events))
      .catch(() => alive && setEvents([]));
    return () => {
      alive = false;
    };
  }, [org.id]);

  const plan = plans.find((p) => p.id === planId);
  const needsPlan = action === "activate" || action === "renew" || action === "change_plan";
  const needsPayment = ["activate", "renew", "extend"].includes(action);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (action === "deactivate" && !(await confirm({ title: `Deactivate ${org.name}?`, description: "Everyone in the organization will lose access until it is reactivated.", confirmLabel: "Deactivate", destructive: true }))) return;
    setBusy(true);
    setMsg(null);
    try {
      await apiFetch(`/api/platform/subscriptions/${org.id}`, {
        method: "POST",
        body: JSON.stringify({
          action,
          planId: needsPlan ? planId || null : null,
          days: action === "extend" ? Number(days) : null,
          amount: needsPayment && amount !== "" ? Number(amount) : null,
          paymentReference: paymentReference.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      await onSaved(`${org.name}: ${ACTION_LABEL[action].toLowerCase()} saved.`);
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
      setBusy(false);
    }
  }

  const current = org.subscription;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {confirmDialog}
        <DialogHeader>
          <DialogTitle>{org.name}</DialogTitle>
          <DialogDescription>
            {current ? (
              <>
                {current.planName} · {statusLabel(org).label} · expires {fmtDate(current.expiresAt)} · {org.activeEmployees} active employees
              </>
            ) : (
              "No subscription yet — activate a plan to give this organization access."
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Action">
              <Select value={action} onChange={(e) => setAction(e.target.value as Action)}>
                {Object.entries(ACTION_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={action === "change_plan" || action === "activate" ? "Plan" : "Plan (optional change)"}>
              <Select value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={!needsPlan && action !== "extend" && action !== "deactivate" && action !== "reactivate"}>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {money(p.price, p.currency)} / {p.durationDays}d
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {plan && (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-[13px] text-foreground/80 ring-1 ring-inset ring-border">
              {plan.durationDays}-day term · {plan.modules.length} modules ·{" "}
              {plan.maxEmployees == null ? "unlimited employees" : `up to ${plan.maxEmployees} employees`}
            </p>
          )}

          {action === "extend" && (
            <Field label="Extend by (days)">
              <Input type="number" min={1} max={3650} required value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
          )}

          {needsPayment && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received (optional)">
                <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={plan ? String(Number(plan.price)) : "0"} />
              </Field>
              <Field label="Payment reference">
                <Input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="Invoice / UTR / receipt no." maxLength={120} />
              </Field>
            </div>
          )}

          <Field label="Notes (optional)">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything worth remembering about this change" maxLength={500} />
          </Field>

          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Close
            </Button>
            <Button type="submit" disabled={busy || (needsPlan && !planId)}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>

        <div className="mt-2">
          <p className="mb-2 text-sm font-semibold text-foreground">History</p>
          {!events ? (
            <Spinner />
          ) : events.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No changes recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl ring-1 ring-inset ring-border">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2 text-[13px]">
                  <span className="font-medium text-foreground">{e.type}</span>
                  <span className="text-muted-foreground">{fmtDate(e.createdAt)}</span>
                  {e.toExpiresAt && <span className="text-muted-foreground">→ expires {fmtDate(e.toExpiresAt)}</span>}
                  {e.amount && <span className="text-muted-foreground">{money(e.amount, e.currency ?? "INR")}</span>}
                  {e.paymentReference && <span className="text-muted-foreground">ref {e.paymentReference}</span>}
                  <span className="ml-auto text-muted-foreground">{e.actorEmail}</span>
                  {e.notes && <span className="w-full text-muted-foreground">{e.notes}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ACTION_LABEL: Record<Action, string> = {
  activate: "Activate membership",
  renew: "Renew (add one plan term)",
  extend: "Extend by days",
  change_plan: "Change plan only",
  deactivate: "Deactivate membership",
  reactivate: "Reactivate membership",
};

/* ------------------------------------------------------------------------- Plans tab */

type PlanDraft = {
  id: string | null;
  slug: string;
  name: string;
  description: string;
  price: string;
  currency: string;
  durationDays: string;
  maxEmployees: string;
  active: boolean;
  sortOrder: string;
  modules: Set<ModuleKey>;
};

const emptyPlan = (): PlanDraft => ({
  id: null,
  slug: "",
  name: "",
  description: "",
  price: "0",
  currency: "INR",
  durationDays: "30",
  maxEmployees: "",
  active: true,
  sortOrder: "0",
  modules: new Set(),
});

const toDraft = (p: Plan): PlanDraft => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  description: p.description ?? "",
  price: p.price,
  currency: p.currency,
  durationDays: String(p.durationDays),
  maxEmployees: p.maxEmployees == null ? "" : String(p.maxEmployees),
  active: p.active,
  sortOrder: String(p.sortOrder),
  modules: new Set(p.modules),
});

function PlansTab({ plans, onChanged }: { plans: Plan[]; onChanged: () => Promise<void> }) {
  const [draft, setDraft] = useState<PlanDraft>(() => (plans[0] ? toDraft(plans[0]) : emptyPlan()));
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  const toggle = (key: ModuleKey, on: boolean) =>
    setDraft((d) => {
      const modules = new Set(d.modules);
      if (on) modules.add(key);
      else modules.delete(key);
      return { ...d, modules };
    });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const body = JSON.stringify({
      slug: draft.slug.trim(),
      name: draft.name.trim(),
      description: draft.description.trim() || null,
      price: Number(draft.price),
      currency: draft.currency.trim().toUpperCase(),
      durationDays: Number(draft.durationDays),
      maxEmployees: draft.maxEmployees.trim() === "" ? null : Number(draft.maxEmployees),
      active: draft.active,
      sortOrder: Number(draft.sortOrder),
      modules: [...draft.modules],
    });
    try {
      if (draft.id) await apiFetch(`/api/platform/plans/${draft.id}`, { method: "PATCH", body });
      else await apiFetch("/api/platform/plans", { method: "POST", body });
      await onChanged();
      setMsg({ kind: "success", text: draft.id ? "Plan saved." : `"${draft.name}" created.` });
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft.id) return;
    if (!(await confirm({ title: `Delete "${draft.name}"?`, description: "This can't be undone. Plans in use can't be deleted.", confirmLabel: "Delete plan", destructive: true }))) return;
    setBusy(true);
    try {
      await apiFetch(`/api/platform/plans/${draft.id}`, { method: "DELETE" });
      await onChanged();
      setDraft(emptyPlan());
      setMsg({ kind: "success", text: "Plan deleted." });
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
      {confirmDialog}
      <div className="flex flex-col gap-2 self-start">
        <Button variant="secondary" onClick={() => setDraft(emptyPlan())} className="justify-start">
          New plan
        </Button>
        <ul className="flex flex-col gap-1">
          {plans.map((p) => {
            const active = p.id === draft.id;
            return (
              <li key={p.id}>
                <button
                  onClick={() => setDraft(toDraft(p))}
                  aria-current={active ? "true" : undefined}
                  className={cx(
                    "flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left transition-colors",
                    active ? "bg-card shadow-xs ring-1 ring-inset ring-border" : "hover:bg-muted",
                  )}
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    {p.name}
                    {!p.active && <span className="text-xs font-normal text-muted-foreground">(inactive)</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {money(p.price, p.currency)} / {p.durationDays}d · {p.subscriptionCount} org{p.subscriptionCount === 1 ? "" : "s"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <form onSubmit={save} className="min-w-0">
        <Card>
          <CardTitle>{draft.id ? "Edit plan" : "New plan"}</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              <Input required maxLength={60} value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="e.g. Growth" />
            </Field>
            <Field label="Slug (machine name)">
              <Input required maxLength={40} value={draft.slug} onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value.toLowerCase() }))} placeholder="growth" />
            </Field>
            <Field label="Description (optional)">
              <Input maxLength={300} value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} />
            </Field>
            <Field label="Term (days)">
              <Input type="number" min={1} max={3650} required value={draft.durationDays} onChange={(e) => setDraft((d) => ({ ...d, durationDays: e.target.value }))} />
            </Field>
            <Field label="Price">
              <Input type="number" min={0} step="0.01" required value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} />
            </Field>
            <Field label="Currency">
              <Input maxLength={8} required value={draft.currency} onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value.toUpperCase() }))} />
            </Field>
            <Field label="Max active employees (blank = unlimited)">
              <Input type="number" min={1} value={draft.maxEmployees} onChange={(e) => setDraft((d) => ({ ...d, maxEmployees: e.target.value }))} />
            </Field>
            <Field label="Sort order">
              <Input type="number" min={0} max={1000} value={draft.sortOrder} onChange={(e) => setDraft((d) => ({ ...d, sortOrder: e.target.value }))} />
            </Field>
          </div>

          <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm">
            <Checkbox checked={draft.active} onCheckedChange={(v) => setDraft((d) => ({ ...d, active: v === true }))} />
            Available for assignment
          </label>
        </Card>

        <Card className="mt-5">
          <CardTitle>Included modules</CardTitle>
          <ul className="grid gap-2 sm:grid-cols-2">
            {PLAN_MODULES.map((m) => (
              <li key={m.key}>
                <label className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-muted">
                  <Checkbox className="mt-0.5 shrink-0" checked={draft.modules.has(m.key)} onCheckedChange={(v) => toggle(m.key, v === true)} />
                  <span>
                    <span className="block text-sm font-medium text-foreground">{m.label}</span>
                    <span className="block text-[13px] text-muted-foreground">{m.description}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </Card>

        {msg && (
          <div className="mt-4">
            <Alert kind={msg.kind}>{msg.text}</Alert>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border py-4">
          <Button type="submit" disabled={busy || !draft.name.trim() || !draft.slug.trim()}>
            {busy ? "Saving…" : draft.id ? "Save changes" : "Create plan"}
          </Button>
          {draft.id && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy || draft.active}
              onClick={remove}
              title={draft.active ? "Deactivate this plan before deleting it" : undefined}
              className="text-rose-600 dark:text-rose-400"
            >
              Delete plan
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
