import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

// Same geometry as public/brand/mark-light.svg: one unbroken ribbon that forms three people arm in arm.
const RIBBON = "M9 82V67C9 47 33 47 33 64C33 74 34 74 34 62C34 38 62 38 62 62C62 74 63 74 63 64C63 47 87 47 87 67V82";
// `at` is when the ribbon's drawing reaches that person, so each head lands as their shoulders appear.
const HEADS = [
  { cx: 21, cy: 34.5, r: 9, at: "0.35s" },
  { cx: 48, cy: 25, r: 10.5, at: "0.65s" },
  { cx: 75, cy: 34.5, r: 9, at: "0.95s" },
];

/** The logo drawing itself: once by default (opening splash), or drawing and undrawing until unmounted with `loop`. */
export function AnimatedLogoMark({ loop = false, className }: { loop?: boolean; className?: string }) {
  const ribbon = { d: RIBBON, fill: "none", stroke: "currentColor", strokeWidth: 11, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg aria-hidden viewBox="2 13 92 76" className={cn("w-auto overflow-visible text-[#0080cc] dark:text-[#3da9f5]", loop && "logo-loop", className)}>
      {/* Faint full mark, so a very short load never shows an empty space. */}
      {loop && (
        <g opacity={0.15}>
          <path {...ribbon} />
          {HEADS.map(({ cx, cy, r }) => (
            <circle key={cx} cx={cx} cy={cy} r={r} fill="currentColor" />
          ))}
        </g>
      )}
      <path {...ribbon} className="logo-splash-ribbon" pathLength={1} />
      {HEADS.map(({ at, ...circle }) => (
        <circle key={circle.cx} className="logo-splash-head" {...circle} fill="currentColor" style={{ "--at": at } as CSSProperties} />
      ))}
    </svg>
  );
}

/** Full-screen loader for the signed-in app. Pass `overlay` to cover the app shell (sidebar/header). */
export function LogoLoadingScreen({ overlay = false }: { overlay?: boolean }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className={cn(
        "flex items-center justify-center px-6",
        overlay ? "fixed inset-0 z-50 bg-background/95 backdrop-blur-2xl" : "min-h-screen w-full flex-1",
      )}
    >
      <AnimatedLogoMark loop className="h-24 sm:h-28" />
    </div>
  );
}
