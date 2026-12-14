"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, errorMessage, invalidateApiCache } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle } from "@/components/ui";
import { MAX_BANNER_BYTES, formatBytes } from "@/lib/upload-limits";
import { shrinkImage } from "@/lib/shrink-image";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Wider images are scaled down to this before upload (2× the ~1500 px the header is shown at, capped). */
const BANNER_MAX_WIDTH = 2400;
/** Largest original we'll decode in the browser for resizing. */
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;

/** For responses without our JSON error body (platform 413s, gateway errors, HTML error pages). */
function uploadFailureMessage(status: number): string {
  if (status === 413) return `The image is too large to upload. The banner can be at most ${formatBytes(MAX_BANNER_BYTES)}.`;
  if (status === 401) return "Your session has expired. Sign in again and retry.";
  if (status === 403) return "You don't have permission to change the company banner.";
  if (status >= 500) return `The server couldn't save the banner (error ${status}). Try again in a moment.`;
  return `Upload failed (error ${status}).`;
}

/** Upload / remove the company banner shown at the top of every employee profile. */
export function BannerUpload() {
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiFetch<{ organization: { bannerUrl: string | null } }>("/api/me")
      .then((r) => setBannerUrl(r.organization.bannerUrl))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function upload(picked: File | undefined) {
    if (!picked) return;
    setError(null);
    if (!ACCEPTED_TYPES.includes(picked.type)) {
      setError(`"${picked.name}" is not a JPEG, PNG or WebP image.`);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (picked.size > MAX_SOURCE_BYTES) {
      setError(`"${picked.name}" is ${formatBytes(picked.size)}, too large to process. Pick an image under ${formatBytes(MAX_SOURCE_BYTES)}.`);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setBusy(true);
    try {
      // Downscale/re-encode in the browser first: an oversized body never reaches our route
      // (Vercel answers 413 in plain text), so the limit has to be met before sending.
      const file = await shrinkImage(picked, { maxWidth: BANNER_MAX_WIDTH, maxBytes: MAX_BANNER_BYTES });
      if (file.size > MAX_BANNER_BYTES) {
        throw new Error(`Even after resizing, "${picked.name}" is ${formatBytes(file.size)}. The banner can be at most ${formatBytes(MAX_BANNER_BYTES)}; try a simpler image.`);
      }
      const body = new FormData();
      body.append("file", file);
      // Plain fetch: apiFetch forces a JSON Content-Type, which breaks the multipart boundary.
      const res = await fetch("/api/organization/banner", { method: "PUT", body });
      invalidateApiCache();
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? uploadFailureMessage(res.status));
      setBannerUrl(json.bannerUrl);
    } catch (err) {
      // fetch() itself rejects with a TypeError when the network or connection drops.
      setError(err instanceof TypeError ? "Couldn't reach the server. Check your connection and try again." : errorMessage(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/organization/banner", { method: "DELETE" });
      invalidateApiCache();
      setBannerUrl(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardTitle>Company banner</CardTitle>
      <p className="mb-4 text-sm text-muted-foreground">Shown at the top of every employee profile. Use a wide image, about 1500 × 300 px.</p>
      <div className="relative mb-4 h-28 overflow-hidden rounded-xl bg-night ring-1 ring-inset ring-border sm:h-36">
        {bannerUrl ? (
          // Served by our auth-checked API route (private bucket), so next/image's optimizer can't fetch it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={bannerUrl} alt="Company banner" className="size-full object-cover" />
        ) : (
          <p className="flex size-full items-center justify-center text-sm text-white/60">No banner yet, the default artwork is shown</p>
        )}
      </div>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <input ref={fileRef} type="file" accept={ACCEPTED_TYPES.join(",")} hidden onChange={(e) => upload(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? "Saving…" : bannerUrl ? "Change banner" : "Upload banner"}
        </Button>
        {bannerUrl && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={remove}>
            Remove
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          JPEG, PNG or WebP · <span className="font-medium text-foreground">max {formatBytes(MAX_BANNER_BYTES)}</span>; larger images are resized automatically
        </p>
      </div>
    </Card>
  );
}
