"use client";

import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { authClient, authError } from "@/lib/auth-client";

export function ConsentForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setBusy(true);
    setError(null);
    const { data, error } = await authClient.oauth2.consent({ accept });
    const url = (data as { url?: string; redirect_uri?: string } | null)?.url ?? (data as { redirect_uri?: string } | null)?.redirect_uri;
    if (url) return window.location.assign(url);
    setError(authError(error));
    setBusy(false);
  }

  return (
    <div className="mt-6 grid gap-3">
      <Button type="button" className="h-11" disabled={busy} onClick={() => answer(true)}>Allow</Button>
      <Button type="button" variant="secondary" className="h-11" disabled={busy} onClick={() => answer(false)}>Deny</Button>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
