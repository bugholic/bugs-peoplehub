"use client";

/**
 * A script that runs while the browser parses the server HTML, before first paint.
 * The type differs on the client so React doesn't warn about rendering a <script> (see the Next.js guide "preventing flash before hydration").
 */
export function InlineScript({ html }: { html: string }) {
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
