import { InlineScript } from "@/components/inline-script";
import { AnimatedLogoMark } from "@/components/logo-loader";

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
        <AnimatedLogoMark className="h-32 sm:h-40" />
        <p className="logo-splash-name text-4xl font-bold leading-none tracking-tight sm:text-5xl">
          Peoples<span className="text-[#0080cc] dark:text-[#3da9f5]">Hub</span>
        </p>
      </div>
    </>
  );
}
