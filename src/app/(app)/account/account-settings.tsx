"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardTitle, Field, Input } from "@/components/ui";
import { authClient, authError } from "@/lib/auth-client";

type Msg = { kind: "error" | "success"; text: string } | null;

export function AccountSettings({ hasPassword, hasGoogle, google }: { hasPassword: boolean; hasGoogle: boolean; google: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function run(call: () => Promise<{ error: { message?: string } | null }>, success: string) {
    setBusy(true);
    setMsg(null);
    const { error } = await call();
    setMsg(error ? { kind: "error", text: authError(error) } : { kind: "success", text: success });
    setBusy(false);
    return !error;
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true }),
      "Password changed. Other devices were signed out.",
    );
    if (ok) {
      setCurrent("");
      setNext("");
    }
  }

  return (
    <div className="grid max-w-3xl gap-6">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Card>
        <CardTitle>Password</CardTitle>
        {hasPassword ? (
          <form onSubmit={changePassword} className="grid gap-3 sm:max-w-sm">
            <Field label="Current password">
              <Input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
            <Field label="New password">
              <Input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} />
            </Field>
            <Button type="submit" disabled={busy}>Change password</Button>
          </form>
        ) : (
          <p className="text-sm">
            You don&apos;t have a password yet. <Link className="underline" href="/forgot-password">Email yourself a link</Link> to set one.
          </p>
        )}
      </Card>
      {google && (
        <Card>
          <CardTitle>Google</CardTitle>
          {hasGoogle ? (
            <p className="text-sm">Your Google account is connected.</p>
          ) : (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => authClient.linkSocial({ provider: "google", callbackURL: "/account" })}>
              Connect Google
            </Button>
          )}
        </Card>
      )}
      <Card>
        <CardTitle>Other devices</CardTitle>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => authClient.revokeOtherSessions(), "Signed out everywhere else.")}>
          Sign out other sessions
        </Button>
      </Card>
    </div>
  );
}
