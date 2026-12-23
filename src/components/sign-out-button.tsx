"use client";

import { Button } from "@/components/ui";
import { signOut } from "@/lib/auth-client";

export function SignOutButton({ className }: { className?: string }) {
  return (
    <Button type="button" className={className} onClick={signOut}>
      Sign out
    </Button>
  );
}
