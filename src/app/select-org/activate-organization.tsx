"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useClerk } from "@clerk/nextjs";
import { Alert, Spinner } from "@/components/ui";

/** Makes the organization the user was just added to (by email domain) active, completing Clerk's choose-organization task. */
export function ActivateOrganization({ organizationId }: { organizationId: string }) {
  const { setActive, loaded } = useClerk();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) return;
    setActive({ organization: organizationId })
      // setActive resolves after the session cookie carries the new org, so the RSC request sees it.
      .then(() => router.replace("/dashboard"))
      .catch(() => setError("You were added to your company's organization, but it couldn't be opened. Reload the page to continue."));
  }, [loaded, organizationId, setActive, router]);

  return error ? (
    <Alert>{error}</Alert>
  ) : (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <Spinner />
      Joining your company&apos;s workspace…
    </div>
  );
}
