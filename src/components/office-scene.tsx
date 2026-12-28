"use client";

import { useState, type CSSProperties } from "react";

const SKIN = "#e8b48c";
const HAIR = "#3b2b25";
const TROUSERS = "#6b749c";

type Luggage = "briefcase" | "roller";

/** A side-on person walking to the right, drawn in a 60×100 box with their feet at y=92. */
function Walker({ coat, luggage = "briefcase" }: { coat: string; luggage?: Luggage }) {
  // Limbs are drawn from their joint at (0,0), so the CSS rotation swings them from the hip or shoulder.
  const limb = (x: number, y: number, length: number, color: string, width: number, className: string) => (
    <g transform={`translate(${x} ${y})`}>
      <line className={className} x1="0" y1="0" x2="0" y2={length} stroke={color} strokeWidth={width} strokeLinecap="round" />
    </g>
  );
  return (
    <g className="walker-bob">
      {luggage === "roller" && (
        <g>
          <path d="M30 52 L14 62" stroke="#8b8fa8" strokeWidth="2" fill="none" />
          <rect x="3" y="62" width="17" height="25" rx="3" fill="var(--marigold)" />
          <circle cx="7" cy="90" r="2.5" fill="#44475c" />
          <circle cx="16" cy="90" r="2.5" fill="#44475c" />
        </g>
      )}
      {limb(30, 58, 33, TROUSERS, 7, "walker-leg-back")}
      {limb(30, 58, 33, TROUSERS, 7, "walker-leg-front")}
      <line x1="30" y1="32" x2="30" y2="58" stroke={coat} strokeWidth="15" strokeLinecap="round" />
      <circle cx="31" cy="16" r="9" fill={SKIN} />
      <path d="M22 15 a9 9 0 0 1 18 -2 q-8 1 -12 -3 q-1 5 -6 5z" fill={HAIR} />
      <g transform="translate(31 33)">
        <g className="walker-arm">
          <line x1="0" y1="0" x2="0" y2="22" stroke={coat} strokeWidth="6" strokeLinecap="round" />
          <circle cx="0" cy="24" r="3" fill={SKIN} />
          {luggage === "briefcase" && (
            <>
              <path d="M-3 28 v-3 h6 v3" stroke="#7c4a21" strokeWidth="2" fill="none" />
              <rect x="-9" y="28" width="18" height="13" rx="2.5" fill="#a5652f" />
            </>
          )}
        </g>
      </g>
    </g>
  );
}

const COMMUTERS: { coat: string; luggage: Luggage; seconds: number; delay: number; size: number; rest: string }[] = [
  { coat: "var(--primary)", luggage: "briefcase", seconds: 22, delay: 0, size: 96, rest: "8vw" },
  { coat: "#10b981", luggage: "roller", seconds: 30, delay: -8, size: 84, rest: "26vw" },
  { coat: "#f43f5e", luggage: "briefcase", seconds: 26, delay: -17, size: 90, rest: "47vw" },
  { coat: "#0ea5e9", luggage: "roller", seconds: 34, delay: -26, size: 76, rest: "66vw" },
  { coat: "#a855f7", luggage: "briefcase", seconds: 19, delay: -13, size: 104, rest: "84vw" },
];

/** A head-and-shoulders portrait of the same employee who walks the street and sits at the desk. */
export function EmployeeAvatar() {
  return (
    <svg aria-hidden viewBox="0 0 64 64" className="size-16 shrink-0 rounded-full bg-accent ring-2 ring-primary/30">
      <path d="M10 64 c0 -17 10 -24 22 -24 s22 7 22 24z" fill="var(--primary)" />
      <path d="M26 41 l6 8 6 -8z" fill="#fff" />
      <path d="M31 46 h2 l2 12 -3 3 -3 -3z" fill="var(--marigold)" />
      <circle cx="32" cy="27" r="13" fill={SKIN} />
      <path d="M19 27 a13 14 0 0 1 26 -3 q-10 1 -16 -6 q-2 7 -10 9z" fill={HAIR} />
      <circle cx="27" cy="28" r="1.5" fill={HAIR} />
      <circle cx="37" cy="28" r="1.5" fill={HAIR} />
      <path d="M27 33 q5 4 10 0" stroke={HAIR} strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

const BUILDINGS = [44, 70, 52, 92, 60, 40, 78, 56, 100, 48, 66, 84];

/** The street under the sign-in panel: people with their bags on the way to work. Decorative. */
export function CommuterStreet() {
  return (
    <div aria-hidden className="pointer-events-none relative -mt-20 h-[clamp(11rem,30vh,20rem)] w-full shrink-0 overflow-hidden">
      <div className="absolute inset-x-0 top-0 bottom-7 flex items-end justify-between gap-2 px-2 text-primary/10 dark:text-primary/20">
        {BUILDINGS.map((height, i) => (
          <div key={i} className="flex-1 rounded-t-md bg-current" style={{ height: `${height * 0.82}%` }} />
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-7 border-t border-border bg-muted" />
      {COMMUTERS.map((c) => (
        <svg
          key={c.coat}
          viewBox="0 0 60 100"
          className="commuter absolute bottom-2 left-0 aspect-[3/5] overflow-visible"
          style={{ height: `${c.size * 0.66}%`, animationDuration: `${c.seconds}s`, animationDelay: `${c.delay}s`, "--rest": c.rest } as CSSProperties}
        >
          <Walker coat={c.coat} luggage={c.luggage} />
        </svg>
      ))}
    </div>
  );
}

/**
 * An office desk for the check-in card. Empty until `seated`; then someone walks in, sits down and starts
 * typing. On check-out they get up and walk away. Furniture takes the surrounding text colour.
 * `screen` is shown on the monitor, which lights up while they're there.
 */
export function DeskScene({ seated, screen, className = "" }: { seated: boolean; screen?: { time: string; caption: string; progress: number }; className?: string }) {
  // Only animate someone leaving if they were here: an empty desk on first load stays still.
  const [wasSeated, setWasSeated] = useState(seated);
  if (seated && !wasSeated) setWasSeated(true);
  const leaving = !seated && wasSeated;
  const lit = `fill 300ms ${seated ? "1.6s" : "0s"}`;

  return (
    <svg
      viewBox="46 0 214 116"
      role="img"
      aria-label={`${seated ? "You are at your desk" : "Your desk is empty"}${screen ? `. Worked ${screen.time} ${screen.caption}` : ""}`}
      className={className}
    >
      <line x1="0" y1="113" x2="260" y2="113" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />

      {/* chair */}
      <g stroke="currentColor" strokeOpacity="0.45" strokeWidth="4" strokeLinecap="round" fill="none">
        <path d="M80 48 V81 H108" />
        <path d="M94 83 V106 M82 110 L94 104 L106 110" />
      </g>

      {(seated || leaving) && (
        <g key={seated ? "sit" : "stand"} className={seated ? "desk-sit" : "desk-stand"}>
          <path d="M96 76 H122 V108" stroke={TROUSERS} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <line x1="96" y1="74" x2="100" y2="50" stroke="var(--primary)" strokeWidth="15" strokeLinecap="round" />
          <circle cx="104" cy="35" r="9" fill={SKIN} />
          <path d="M95 34 a9 9 0 0 1 18 -2 q-8 1 -12 -3 q-1 5 -6 5z" fill={HAIR} />
          <g className={seated ? "desk-typing" : undefined}>
            <path d="M101 52 L116 67 L138 67" stroke="var(--primary)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <circle cx="141" cy="67" r="3" fill={SKIN} />
          </g>
        </g>
      )}

      {/* desk, keyboard, monitor, mug and plant */}
      <g fill="currentColor">
        <rect x="126" y="72" width="132" height="6" rx="2" fillOpacity="0.6" />
        <rect x="132" y="78" width="5" height="35" fillOpacity="0.35" />
        <rect x="246" y="78" width="5" height="35" fillOpacity="0.35" />
        <rect x="136" y="69" width="24" height="3" rx="1" fillOpacity="0.45" />
        <rect x="193" y="60" width="8" height="12" fillOpacity="0.45" />
        <rect x="147" y="4" width="100" height="59" rx="4" fillOpacity="0.55" />
      </g>
      <rect x="150" y="7" width="94" height="53" rx="2" fill={seated ? "#bae6fd" : "#1f2233"} style={{ transition: lit }} />
      {screen && (
        <g fill={seated ? "#0f172a" : "#c7c9d9"} textAnchor="middle" style={{ transition: lit }} className="tabular-nums">
          <text x="197" y="30" fontSize="14" fontWeight="600" style={{ fill: "inherit" }}>
            {screen.time}
          </text>
          <text x="197" y="41" fontSize="7" fillOpacity="0.7">
            {screen.caption}
          </text>
          <rect x="159" y="48" width="76" height="4" rx="2" fillOpacity="0.2" />
          <rect x="159" y="48" width={76 * screen.progress} height="4" rx="2" fill="var(--marigold)" />
        </g>
      )}
      <rect x="164" y="63" width="8" height="9" rx="1.5" fill="var(--marigold)" />
      <path d="M254 72 q-6 -12 1 -18 q6 8 1 18z" fill="#10b981" />

      {seated && (
        <g key="in" className="desk-walk-in">
          <Walker coat="var(--primary)" />
        </g>
      )}
      {leaving && (
        <g key="out" className="desk-walk-out">
          <g transform="translate(60 0) scale(-1 1)">
            <Walker coat="var(--primary)" />
          </g>
        </g>
      )}
    </svg>
  );
}
