"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle, Field, Input, Segmented, Select } from "@/components/ui";
import { Switch } from "@/components/ui/switch";
import { useConfirm } from "@/components/confirm-dialog";

type Provider = "gmail" | "resend" | "smtp";

type Settings = {
  provider: Provider;
  enabled: boolean;
  fromName: string | null;
  fromEmail: string;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  smtpUser: string | null;
  lastTestedAt: string | null;
  lastError: string | null;
  updatedAt: string;
};
type Response = { settings: Settings | null; platformDefault: boolean };

type Form = {
  provider: Provider;
  enabled: boolean;
  fromName: string;
  fromEmail: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUser: string;
  secret: string;
};

const PROVIDERS = [
  { value: "gmail", label: "Gmail" },
  { value: "resend", label: "Resend" },
  { value: "smtp", label: "Other (SMTP)" },
] as const;

/** Host/port shortcuts for common SMTP services; everything stays editable. */
const SMTP_PRESETS = [
  { label: "Brevo", host: "smtp-relay.brevo.com", port: 587 },
  { label: "SendGrid", host: "smtp.sendgrid.net", port: 587, user: "apikey" },
  { label: "Mailjet", host: "in-v3.mailjet.com", port: 587 },
  { label: "Zoho Mail", host: "smtp.zoho.com", port: 465 },
  { label: "Amazon SES (us-east-1)", host: "email-smtp.us-east-1.amazonaws.com", port: 587 },
] as const;

const toForm = (s: Settings | null): Form => ({
  provider: s?.provider ?? "gmail",
  enabled: s?.enabled ?? true,
  fromName: s?.fromName ?? "",
  fromEmail: s?.fromEmail ?? "",
  smtpHost: s?.smtpHost ?? "",
  smtpPort: s?.smtpPort ? String(s.smtpPort) : "587",
  smtpSecure: s?.smtpSecure ?? false,
  smtpUser: s?.smtpUser ?? "",
  secret: "",
});

function payload(f: Form) {
  const base = { provider: f.provider, enabled: f.enabled, fromName: f.fromName.trim() || null, fromEmail: f.fromEmail.trim() };
  const secret = f.secret.trim() || undefined;
  if (f.provider === "resend") return { ...base, apiKey: secret };
  if (f.provider === "gmail") return { ...base, password: secret };
  return { ...base, smtpHost: f.smtpHost.trim(), smtpPort: Number(f.smtpPort), smtpSecure: f.smtpSecure, smtpUser: f.smtpUser.trim(), password: secret };
}

const formatWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Settings → Email (T9): the organization's own sender for notification emails: its Google
 * account (App Password), Resend, or any SMTP service. Credentials go in, never come back out.
 */
export function EmailSetting() {
  const [data, setData] = useState<Response | null>(null);
  const [form, setForm] = useState<Form>(() => toForm(null));
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | "remove" | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const load = (r: Response) => {
    setData(r);
    setForm(toForm(r.settings));
  };

  useEffect(() => {
    apiFetch<Response>("/api/organization/email")
      .then(load)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const saved = data?.settings ?? null;
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(toForm(saved)), [form, saved]);
  // The saved secret can only be kept for the same provider.
  const secretSaved = saved?.provider === form.provider;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function run(kind: "save" | "test" | "remove", fn: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
      // A failed test is recorded server-side; reload to show it.
      if (kind === "test") apiFetch<Response>("/api/organization/email").then(load, () => {});
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("save", async () => {
      load(await apiFetch<Response>("/api/organization/email", { method: "PUT", body: JSON.stringify(payload(form)) }));
      setMessage("Saved. Send a test email to check it works.");
    });

  const test = () =>
    run("test", async () => {
      const r = await apiFetch<{ sentTo: string }>("/api/organization/email/test", { method: "POST" });
      setMessage(`Test email sent to ${r.sentTo}. Check the inbox (and spam folder).`);
      load(await apiFetch<Response>("/api/organization/email"));
    });

  async function remove() {
    const ok = await confirm({
      title: "Remove this email sender?",
      description: data?.platformDefault
        ? "Its saved credentials are deleted, and notification emails go out from PeopleHub's default sender instead."
        : "Its saved credentials are deleted, and notification emails stop until you set up a sender again.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;
    await run("remove", async () => {
      await apiFetch("/api/organization/email", { method: "DELETE" });
      load({ settings: null, platformDefault: data?.platformDefault ?? false });
      setMessage("Sender removed.");
    });
  }

  const status = !data
    ? null
    : saved
      ? saved.enabled
        ? `On · ${PROVIDERS.find((p) => p.value === saved.provider)?.label}`
        : "Off"
      : data.platformDefault
        ? "On · PeopleHub default"
        : "Not set up";

  const canTest = !!data && !dirty && (saved ? saved.enabled : data.platformDefault);

  return (
    <Card className="mb-6">
      <CardTitle action={status && <span className="text-xs font-medium text-muted-foreground">{status}</span>}>Email notifications</CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        Leave requests, approvals, reminders and attendance alerts are emailed to employees as well as shown in the app. Choose the account they&apos;re sent from.
        {!saved && data?.platformDefault && " Until you set one up, PeopleHub's default sender is used."}
      </p>

      <div className="mb-4">
        <Segmented options={PROVIDERS} value={form.provider} onChange={(v) => set("provider", v)} />
      </div>

      <div className="mb-4 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
        {form.provider === "gmail" && (
          <>
            Sends from your Gmail or Google Workspace account. Turn on 2-Step Verification for it, then create an App Password at{" "}
            <a className="underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">
              myaccount.google.com/apppasswords
            </a>{" "}
            and paste it below. Your normal Google password won&apos;t work. Google allows about 500 emails a day (2,000 on Workspace).
          </>
        )}
        {form.provider === "resend" && (
          <>
            Create an API key at{" "}
            <a className="underline" href="https://resend.com/api-keys" target="_blank" rel="noreferrer">
              resend.com/api-keys
            </a>
            . The From address must be on a domain you&apos;ve verified in Resend.
          </>
        )}
        {form.provider === "smtp" && <>Works with any email service that offers SMTP: Brevo, SendGrid, Mailjet, Zoho, Amazon SES, your own mail server, and so on.</>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="From name">
          <Input value={form.fromName} onChange={(e) => set("fromName", e.target.value)} placeholder="e.g. Acme HR" maxLength={100} />
        </Field>
        <Field label={form.provider === "gmail" ? "Gmail address" : "From email"}>
          <Input type="email" value={form.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} placeholder={form.provider === "gmail" ? "you@gmail.com" : "hr@yourcompany.com"} />
        </Field>

        {form.provider === "smtp" && (
          <>
            <Field label="Fill in settings for">
              <Select
                value=""
                onChange={(e) => {
                  const p = SMTP_PRESETS.find((x) => x.label === e.target.value);
                  if (p) setForm((f) => ({ ...f, smtpHost: p.host, smtpPort: String(p.port), smtpSecure: p.port === 465, smtpUser: "user" in p ? p.user : f.smtpUser }));
                }}
              >
                <option value="">Choose a service (optional)</option>
                {SMTP_PRESETS.map((p) => (
                  <option key={p.label} value={p.label}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="SMTP host">
              <Input value={form.smtpHost} onChange={(e) => set("smtpHost", e.target.value)} placeholder="smtp.example.com" />
            </Field>
            <Field label="Port">
              <Input
                inputMode="numeric"
                value={form.smtpPort}
                onChange={(e) => {
                  const port = e.target.value.replace(/\D/g, "");
                  setForm((f) => ({ ...f, smtpPort: port, smtpSecure: port === "465" ? true : port === "587" ? false : f.smtpSecure }));
                }}
              />
            </Field>
            <Field label="Username">
              <Input value={form.smtpUser} onChange={(e) => set("smtpUser", e.target.value)} autoComplete="off" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
              <Switch checked={form.smtpSecure} onCheckedChange={(v) => set("smtpSecure", v)} />
              Connect with TLS from the start (usually port 465; off = STARTTLS, usually 587)
            </label>
          </>
        )}

        <Field label={form.provider === "resend" ? "API key" : form.provider === "gmail" ? "App Password" : "Password"}>
          <Input
            type="password"
            value={form.secret}
            onChange={(e) => set("secret", e.target.value)}
            placeholder={secretSaved ? "Saved · leave blank to keep it" : form.provider === "gmail" ? "16 characters" : ""}
            autoComplete="new-password"
          />
        </Field>
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm">
        <Switch checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} />
        Send notification emails
      </label>

      {saved?.lastError && (
        <div className="mt-4">
          <Alert>Last attempt failed: {saved.lastError}</Alert>
        </div>
      )}
      {saved && !saved.lastError && saved.lastTestedAt && <p className="mt-4 text-sm text-muted-foreground">Last test succeeded {formatWhen(saved.lastTestedAt)}.</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button onClick={save} disabled={!data || !dirty || busy !== null}>
          {busy === "save" ? "Saving…" : "Save"}
        </Button>
        <Button variant="secondary" onClick={test} disabled={!canTest || busy !== null} title={dirty ? "Save your changes first" : undefined}>
          {busy === "test" ? "Sending…" : "Send test email"}
        </Button>
        {saved && (
          <Button variant="ghost" onClick={remove} disabled={busy !== null}>
            {busy === "remove" ? "Removing…" : "Remove sender"}
          </Button>
        )}
      </div>

      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      {message && <div className="mt-4"><Alert kind="success">{message}</Alert></div>}
      {confirmDialog}
    </Card>
  );
}
