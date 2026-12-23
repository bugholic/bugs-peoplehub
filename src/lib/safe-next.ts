/** A same-origin path to continue to after signing in; anything else falls back (no open redirect). */
export const safeNext = (next: string | string[] | undefined, fallback = "/dashboard") =>
  typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
