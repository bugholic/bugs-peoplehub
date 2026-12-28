import type { CSSProperties } from "react";
import { InlineScript } from "@/components/inline-script";

// Same geometry as public/brand/mark-light.svg: one unbroken ribbon that forms three people arm in arm.
const RIBBON = "M9 82V67C9 47 33 47 33 64C33 74 34 74 34 62C34 38 62 38 62 62C62 74 63 74 63 64C63 47 87 47 87 67V82";
// `at` is when the ribbon's drawing reaches that person, so each head lands as their shoulders appear.
const HEADS = [
  { cx: 21, cy: 34.5, r: 9, at: "0.35s" },
  { cx: 48, cy: 25, r: 10.5, at: "0.65s" },
  { cx: 75, cy: 34.5, r: 9, at: "0.95s" },
];

// Runs before the splash is painted: play once per tab session, so refreshes don't replay it.
// If sessionStorage is blocked, the splash is skipped.
const SHOW_ONCE = `try{if(!sessionStorage.getItem("ph-splash")){sessionStorage.setItem("ph-splash","1");document.documentElement.setAttribute("data-splash","")}}catch(e){}`;

/**
 * Opening animation: one ribbon draws itself through three people, their heads land in turn, then the name appears.
 * CSS only (`.logo-splash` in globals.css), so it starts at first paint and never waits for hydration.
 * Hidden unless SHOW_ONCE sets `data-splash` on <html>; skipped when the user prefers reduced motion.
 */
export function LogoSplash() {
  return (
    <>
      <InlineScript html={SHOW_ONCE} />
      <div className="logo-splash" aria-hidden>
        <svg viewBox="2 13 92 76" className="h-32 w-auto overflow-visible text-[#0080cc] sm:h-40 dark:text-[#3da9f5]">
          <path className="logo-splash-ribbon" d={RIBBON} pathLength={1} fill="none" stroke="currentColor" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" />
          {HEADS.map(({ at, ...circle }) => (
            <circle key={circle.cx} className="logo-splash-head" {...circle} fill="currentColor" style={{ "--at": at } as CSSProperties} />
          ))}
        </svg>
        <p className="logo-splash-name text-4xl font-bold leading-none tracking-tight sm:text-5xl">
          Peoples<span className="text-[#0080cc] dark:text-[#3da9f5]">Hub</span>
        </p>
      </div>
    </>
  );
}
