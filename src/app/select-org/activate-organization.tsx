"use client";

import { useEffect, useState } from "react";
import { Alert, Spinner } from "@/components/ui";
import { authClient } from "@/lib/auth-client";

/** Makes the user's only (or just-joined) organization active and opens the app. */
export function ActivateOrganization({ organizationId }: { organizationId: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    authClient.organization.setActive({ organizationId }).then(({ error }) => {
      if (error) setFailed(true);
      else window.location.replace("/dashboard");
    });
  }, [organizationId]);

  return failed ? (
    <Alert>Your organization couldn&apos;t be opened. Reload the page to continue.</Alert>
  ) : (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <Spinner />
      Opening your company&apos;s workspace…
    </div>
  );
}
