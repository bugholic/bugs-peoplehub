"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { NOTIFICATION_GROUPS, type NotificationType } from "@/lib/notification-catalog";

type EmailType = {
  type: NotificationType;
  group: string;
  label: string;
  description: string;
  enabled: boolean;
};

/** Lists every action that can send an email so the organization can switch each one off. */
export function EmailEventsSetting() {
  const [types, setTypes] = useState<EmailType[] | null>(null);
  const [enabled, setEnabled] = useState<Set<NotificationType>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function load(list: EmailType[]) {
    setTypes(list);
    setEnabled(new Set(list.filter((t) => t.enabled).map((t) => t.type)));
  }

  useEffect(() => {
    apiFetch<{ types: EmailType[] }>("/api/organization/email/types")
      .then((r) => load(r.types))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const original = useMemo(
    () => new Set((types ?? []).filter((t) => t.enabled).map((t) => t.type)),
    [types],
  );
  const dirty = useMemo(
    () => !!types && types.some((t) => original.has(t.type) !== enabled.has(t.type)),
    [types, original, enabled],
  );

  function toggle(type: NotificationType, on: boolean) {
    setEnabled((prev) => {
      const next = new Set(prev);
      if (on) next.add(type);
      else next.delete(type);
      return next;
    });
    setMessage(null);
  }

  function toggleGroup(group: string, on: boolean) {
    if (!types) return;
    setEnabled((prev) => {
      const next = new Set(prev);
      for (const t of types.filter((x) => x.group === group)) {
        if (on) next.add(t.type);
        else next.delete(t.type);
      }
      return next;
    });
    setMessage(null);
  }

  async function save() {
    if (!types) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const disabled = types.filter((t) => !enabled.has(t.type)).map((t) => t.type);
      const r = await apiFetch<{ types: EmailType[] }>("/api/organization/email/types", {
        method: "PUT",
        body: JSON.stringify({ disabled }),
      });
      load(r.types);
      setMessage("Saved. These choices apply to new emails from now on.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardTitle
        action={
          types && (
            <span className="text-xs font-medium text-muted-foreground">
              {enabled.size} of {types.length} on
            </span>
          )
        }
      >
        Emails sent
      </CardTitle>
      <p className="-mt-2 mb-4 text-sm text-muted-foreground">
        Choose which actions actually send an email. In-app notifications are always created; turning an action off stops only its email.
      </p>
      {!types ? (
        error ? (
          <Alert>{error}</Alert>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            {NOTIFICATION_GROUPS.map((group) => {
              const items = types.filter((t) => t.group === group);
              if (items.length === 0) return null;
              const allOn = items.every((t) => enabled.has(t.type));
              return (
                <section key={group}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-foreground">{group}</h3>
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      onClick={() => toggleGroup(group, !allOn)}
                    >
                      {allOn ? "Turn all off" : "Turn all on"}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {items.map((t) => (
                      <label key={t.type} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm">
                        <Checkbox
                          checked={enabled.has(t.type)}
                          onCheckedChange={(v) => toggle(t.type, v === true)}
                          className="mt-0.5"
                        />
                        <span>
                          <span className="block font-medium text-foreground">{t.label}</span>
                          <span className="block text-[13px] text-muted-foreground">{t.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
          <div className="mt-5 flex items-center gap-3">
            <Button onClick={save} disabled={!dirty || busy}>
              {busy ? "Saving…" : "Save email choices"}
            </Button>
            {dirty && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
          </div>
        </>
      )}
      {error && types && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {message && (
        <div className="mt-4">
          <Alert kind="success">{message}</Alert>
        </div>
      )}
    </Card>
  );
}
