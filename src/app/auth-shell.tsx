import type { ReactNode } from "react";
import { Logo } from "@/components/nav-sidebar";
import { CommuterStreet } from "@/components/office-scene";
import { ThemeToggle } from "@/components/theme-toggle";

/** Centred panel above a morning-commute street, shared by the signed-out pages. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col overflow-hidden">
      <header className="flex items-center justify-between px-5 py-4">
        <Logo />
        <ThemeToggle />
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 py-2">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 size-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/15 blur-3xl" />
        <div className="relative flex w-full max-w-md flex-col items-center gap-6 rounded-2xl border border-border bg-card p-7 shadow-xl sm:p-8">
          {children}
        </div>
        <p className="relative mt-5 text-center text-sm text-muted-foreground">Your whole team, in one calm place.</p>
      </main>

      <CommuterStreet />
    </div>
  );
}
