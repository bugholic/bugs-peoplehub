"use client";

import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { Button } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import type { AndroidRelease } from "@/lib/mobile-release";

const SEEN_KEY = "ph-app-prompt";

/** There is only an Android app. iPadOS reports itself as a Mac, but with a touch screen. */
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Offers the Android app each time the web app is opened: once per tab session, like LogoSplash, so moving
 * between pages or refreshing doesn't repeat it. Stays hidden until an APK is published, so it never offers a dead link.
 */
export function AppDownloadPrompt() {
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [open, setOpen] = useState(false);
  const [onAndroid, setOnAndroid] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      if (isAppleMobile() || sessionStorage.getItem(SEEN_KEY)) return;
    } catch {
      return; // storage blocked: it would come back on every refresh
    }
    apiFetch<{ android: AndroidRelease | null }>("/api/mobile/version")
      .then(({ android }) => {
        if (!active || !android) return;
        sessionStorage.setItem(SEEN_KEY, "1");
        setRelease(android);
        setOnAndroid(/Android/.test(navigator.userAgent));
        setOpen(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!release) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Smartphone size={20} />
          </span>
          <DialogTitle>Get the PeoplesHub app</DialogTitle>
          <DialogDescription>
            Download the Android app for a better experience: check in from your home screen, apply for leave and approve requests on the go.
            {!onAndroid && " Open this page on your Android phone to install it, or download the file and send it to your phone."}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          Android · version {release.versionName} · {Math.round(release.size / 1024 / 1024)} MB
        </p>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Not now
          </Button>
          <Button asChild>
            <a href={release.apkUrl} onClick={() => setOpen(false)}>
              Download app
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
