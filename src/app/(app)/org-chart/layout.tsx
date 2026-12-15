import type { ReactNode } from "react";
import { PlanModuleGate } from "@/components/plan-module-gate";

export default function Layout({ children }: { children: ReactNode }) {
  return <PlanModuleGate module="org_chart">{children}</PlanModuleGate>;
}
