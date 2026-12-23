"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Alert, Button, Field, Input } from "@/components/ui";
import { authClient, authError } from "@/lib/auth-client";
import { EmployeeAvatar } from "@/components/office-scene";

type Msg = { kind: "error" | "success"; text: string } | null;

function Panel({ title, description, aside, children }: { title: string; description?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="w-full max-w-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
          {description && <p className="mt-2 text-sm text-foreground/80">{description}</p>}
        </div>
        {aside}
      </div>
      <div className="mt-6 grid gap-4">{children}</div>
    </div>
  );
}

/** Runs one auth client call with busy/message state. `run` returns the success message, if any. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  async function submit(run: () => Promise<{ error: { message?: string } | null; success?: string }>) {
    setBusy(true);
    setMsg(null);
    try {
      const { error, success } = await run();
      if (error) setMsg({ kind: "error", text: authError(error) });
      else if (success) setMsg({ kind: "success", text: success });
    } catch {
      setMsg({ kind: "error", text: "Couldn't reach PeopleHub. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }
  return { busy, msg, submit };
}

/** Google's multicolour "G", as their sign-in branding asks for. */
function GoogleIcon() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-[18px]">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function GoogleButton({ callbackURL, disabled }: { callbackURL: string; disabled: boolean }) {
  return (
    <Button
      type="button"
      variant="secondary"
      className="h-11 w-full"
      disabled={disabled}
      onClick={() => authClient.signIn.social({ provider: "google", callbackURL, errorCallbackURL: "/sign-in?error=google" })}
    >
      <GoogleIcon />
      Continue with Google
    </Button>
  );
}

/** When an MCP client is authorizing, the auth response carries its own redirect, which the client follows. */
const continues = (data: unknown) => !!(data as { redirect?: boolean; url?: string } | null)?.url;

export function SignInForm({ next, google, initialError }: { next: string; google: boolean; initialError?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, msg, submit } = useSubmit();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(async () => {
      const { data, error } = await authClient.signIn.email({ email, password });
      if (error?.code === "EMAIL_NOT_VERIFIED") return { error: { message: "Verify your email first. We've sent you a new link." } };
      if (!error && !continues(data)) window.location.assign(next);
      return { error };
    });
  }

  const shown = msg ?? (initialError ? ({ kind: "error", text: initialError } as const) : null);
  return (
    <Panel title="Your desk is waiting" description="Sign in to check in, plan your time off and find your team." aside={<EmployeeAvatar />}>
      {google && (
        <>
          <GoogleButton callbackURL={next} disabled={busy} />
          <p className="text-center text-xs uppercase text-muted-foreground">or</p>
        </>
      )}
      <form onSubmit={onSubmit} className="grid gap-3">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" className="h-11 w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      {shown && <Alert kind={shown.kind}>{shown.text}</Alert>}
      <p className="text-sm text-muted-foreground">
        <Link className="underline" href="/forgot-password">Reset or create your password</Link>
        <br />
        New here? <Link className="underline" href={`/sign-up?next=${encodeURIComponent(next)}`}>Create an account</Link>
      </p>
    </Panel>
  );
}

export function SignUpForm({ next, google, invitedEmail }: { next: string; google: boolean; invitedEmail?: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(invitedEmail ?? "");
  const [password, setPassword] = useState("");
  const { busy, msg, submit } = useSubmit();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(async () => {
      const { error } = await authClient.signUp.email({ name: name.trim(), email, password, callbackURL: next });
      return { error, success: "Check your email and open the link to verify your address." };
    });
  }

  return (
    <Panel title="Create your account">
      {google && (
        <>
          <GoogleButton callbackURL={next} disabled={busy} />
          <p className="text-center text-xs uppercase text-muted-foreground">or</p>
        </>
      )}
      <form onSubmit={onSubmit} className="grid gap-3">
        <Field label="Full name">
          <Input autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email">
          <Input type="email" autoComplete="email" required readOnly={!!invitedEmail} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password (at least 8 characters)">
          <Input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" className="h-11 w-full" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </Button>
      </form>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <p className="text-sm text-muted-foreground">
        Already have an account? <Link className="underline" href={`/sign-in?next=${encodeURIComponent(next)}`}>Sign in</Link>
      </p>
    </Panel>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const { busy, msg, submit } = useSubmit();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(async () => {
      const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      return { error, success: "If an account uses that email, we've sent a link to set a password." };
    });
  }

  return (
    <Panel title="Reset or create your password" description="Enter your work email and we'll send you a link.">
      <form onSubmit={onSubmit} className="grid gap-3">
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Button type="submit" className="h-11 w-full" disabled={busy}>
          {busy ? "Sending…" : "Send link"}
        </Button>
      </form>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Link className="text-sm text-muted-foreground underline" href="/sign-in">Back to sign in</Link>
    </Panel>
  );
}

export function ResetPasswordForm({ token }: { token: string | null }) {
  const [password, setPassword] = useState("");
  const { busy, msg, submit } = useSubmit();

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit(async () => {
      const { error } = await authClient.resetPassword({ newPassword: password, token: token! });
      return { error, success: "Password saved. You can sign in now." };
    });
  }

  return (
    <Panel title="Choose a new password">
      {token ? (
        <form onSubmit={onSubmit} className="grid gap-3">
          <Field label="New password (at least 8 characters)">
            <Input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" className="h-11 w-full" disabled={busy || msg?.kind === "success"}>
            {busy ? "Saving…" : "Save password"}
          </Button>
        </form>
      ) : (
        <Alert>This reset link is invalid or has expired.</Alert>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <p className="text-sm text-muted-foreground">
        <Link className="underline" href="/sign-in">Sign in</Link> · <Link className="underline" href="/forgot-password">Send a new link</Link>
      </p>
    </Panel>
  );
}
