import type { ReactNode } from "react";
import Link from "next/link";
import { requirePlatformAdminPage } from "@/lib/platform-auth";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * Shell for the vendor's platform console. Deliberately separate from (app): it needs a signed-in
 * Clerk user but no organization or employee record.
 */
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const admin = await requirePlatformAdminPage();
  return (
    <div className="min-h-svh bg-background">
      <header className="sticky top-0 z-10 border-b bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link href="/platform" className="flex items-center gap-2.5">
            <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary">
              <span className="absolute left-1 top-1 size-1.5 rounded-full bg-marigold" />
              <span className="absolute bottom-1 right-1 size-2.5 rounded-full bg-white/90" />
            </span>
            <span className="text-sm font-semibold tracking-tight">PeopleHub Platform</span>
          </Link>
          <span className="hidden truncate text-xs text-muted-foreground sm:inline">{admin.email}</span>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/dashboard" className="text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">
              Back to app
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
