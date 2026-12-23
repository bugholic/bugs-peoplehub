"use client";

import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { authClient, authError } from "@/lib/auth-client";

export function AcceptInvitation({ invitationId }: { invitationId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function accept() {
    setBusy(true);
    setError(null);
    // Accepting also makes the organization active on this session.
    const { error } = await authClient.organization.acceptInvitation({ invitationId });
    if (!error) return window.location.assign("/dashboard");
    setError(authError(error));
    setBusy(false);
  }

  return (
    <>
      <Button type="button" className="mt-6 h-11 w-full" disabled={busy} onClick={accept}>
        {busy ? "Joining…" : "Accept invitation"}
      </Button>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
    </>
  );
}
