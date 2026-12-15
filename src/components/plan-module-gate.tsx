import type { ReactNode } from "react";
import { requirePageModule } from "@/lib/authz";
import type { ModuleKey } from "@/lib/plans";

/**
 * Server-side gate for an app section: renders `children` only when the organization's plan
 * includes `module`, otherwise redirects to the dashboard (the nav hides the link too).
 */
export async function PlanModuleGate({ module, children }: { module: ModuleKey; children: ReactNode }) {
  await requirePageModule(module);
  return children;
}
