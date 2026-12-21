"use client";

import { type FormEvent, useRef, useState } from "react";
import { apiFetch, errorMessage, invalidateApiCache } from "@/lib/api-client";
import { Alert, Button, Card, CardTitle, Input } from "@/components/ui";
import { PlusIcon } from "@/components/icons";
import { MAX_POLICY_BYTES, formatBytes } from "@/lib/upload-limits";

export type Policy = {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  pdfUrl: string;
  createdAt: string;
  updatedAt: string;
};

const FILE_ACCEPT = "application/pdf,.pdf";
const FILE_INPUT_CLASS =
  "block w-full text-xs text-muted-foreground file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-foreground";

function validatePdf(file: File): string | null {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return `"${file.name}" is not a PDF file.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > MAX_POLICY_BYTES) {
    return `"${file.name}" is ${formatBytes(file.size)}; the maximum is ${formatBytes(MAX_POLICY_BYTES)}.`;
  }
  return null;
}

function uploadFailure(status: number): string {
  if (status === 413) return `The PDF is too large to upload. The maximum is ${formatBytes(MAX_POLICY_BYTES)}.`;
  if (status === 401) return "Your session has expired. Sign in again and retry.";
  if (status === 403) return "You don't have permission to manage company policies.";
  if (status >= 500) return `The server couldn't save the policy (error ${status}). Try again in a moment.`;
  return `Upload failed (error ${status}).`;
}

/** Plain fetch for multipart bodies: apiFetch forces a JSON Content-Type, which breaks the boundary. */
async function sendMultipart(url: string, method: string, body: FormData) {
  const res = await fetch(url, { method, body });
  invalidateApiCache();
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? uploadFailure(res.status));
  return json;
}

type EditDraft = { id: string; title: string; file: File | null };

/** Company policy PDFs on the home dashboard; people with policies.manage upload, update and remove them here. */
export function PoliciesCard({
  policies,
  canManage,
  onChanged,
  variant = "desktop",
  className,
}: {
  policies: Policy[];
  canManage: boolean;
  onChanged: () => Promise<void> | void;
  variant?: "desktop" | "mobile";
  className?: string;
}) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const addFileRef = useRef<HTMLInputElement>(null);
  const editFileRef = useRef<HTMLInputElement>(null);

  async function addPolicy(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Choose a PDF file to upload.");
      return;
    }
    const invalid = validatePdf(file);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy("add");
    setError(null);
    try {
      const fd = new FormData();
      fd.append("title", title);
      fd.append("file", file);
      await sendMultipart("/api/policies", "POST", fd);
      setTitle("");
      setFile(null);
      if (addFileRef.current) addFileRef.current.value = "";
      await onChanged();
    } catch (err) {
      setError(err instanceof TypeError ? "Couldn't reach the server. Check your connection and try again." : errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function saveEdit(e: FormEvent, draft: EditDraft) {
    e.preventDefault();
    if (draft.file) {
      const invalid = validatePdf(draft.file);
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    setBusy(draft.id);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("title", draft.title);
      if (draft.file) fd.append("file", draft.file);
      await sendMultipart(`/api/policies/${draft.id}`, "PATCH", fd);
      setEditing(null);
      if (editFileRef.current) editFileRef.current.value = "";
      await onChanged();
    } catch (err) {
      setError(err instanceof TypeError ? "Couldn't reach the server. Check your connection and try again." : errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function removePolicy(id: string) {
    setBusy(id);
    setError(null);
    try {
      await apiFetch(`/api/policies/${id}`, { method: "DELETE" });
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const content = (
    <>
      {variant === "desktop" ? (
        <CardTitle action={<span className="text-xs text-muted-foreground">{policies.length} {policies.length === 1 ? "policy" : "policies"}</span>}>
          Policies
        </CardTitle>
      ) : null}
      {error && (
        <div className="mb-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {policies.length === 0 ? (
        <p className="text-sm text-muted-foreground">No company policies have been published yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {policies.map((p) =>
            editing?.id === p.id ? (
              <li key={p.id} className="py-3 first:pt-0 last:pb-0">
                <form onSubmit={(e) => saveEdit(e, editing)} className="flex flex-col gap-3 rounded-xl bg-muted p-4 ring-1 ring-inset ring-border">
                  <p className="text-[13px] font-semibold text-foreground/80">Update policy</p>
                  <Input
                    required
                    maxLength={150}
                    value={editing.title}
                    onChange={(e) => setEditing((ed) => (ed ? { ...ed, title: e.target.value } : ed))}
                    aria-label="Policy title"
                  />
                  <div>
                    <label className="mb-1.5 block text-xs text-muted-foreground" htmlFor={`policy-file-${p.id}`}>
                      Replace PDF (optional; leave empty to keep {p.fileName})
                    </label>
                    <input
                      id={`policy-file-${p.id}`}
                      ref={editFileRef}
                      type="file"
                      accept={FILE_ACCEPT}
                      className={FILE_INPUT_CLASS}
                      onChange={(e) => {
                        const picked = e.target.files?.[0] ?? null;
                        setEditing((ed) => (ed ? { ...ed, file: picked } : ed));
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" size="sm" disabled={busy === p.id}>
                      {busy === p.id ? "Saving…" : "Save"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditing(null);
                        if (editFileRef.current) editFileRef.current.value = "";
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={p.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{p.title}</p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {p.fileName} · {formatBytes(p.fileSize)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Button asChild size="sm" variant="secondary">
                      <a href={p.pdfUrl} target="_blank" rel="noopener noreferrer">
                        View PDF
                      </a>
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy === p.id}
                          onClick={() => {
                            setError(null);
                            setEditing({ id: p.id, title: p.title, file: null });
                            if (editFileRef.current) editFileRef.current.value = "";
                          }}
                          aria-label={`Update ${p.title}`}
                        >
                          Update
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy === p.id}
                          onClick={() => removePolicy(p.id)}
                          className="text-rose-600 dark:text-rose-400"
                          aria-label={`Remove ${p.title}`}
                        >
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {canManage && (
        <form onSubmit={addPolicy} className="mt-4 flex flex-col gap-3 rounded-xl bg-muted p-4 ring-1 ring-inset ring-border">
          <p className="text-[13px] font-semibold text-foreground/80">Add a policy</p>
          <Input
            placeholder="Title, e.g. Work from home policy"
            required
            maxLength={150}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Policy title"
          />
          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground" htmlFor="policy-file-new">
              Policy PDF · max {formatBytes(MAX_POLICY_BYTES)}
            </label>
            <input
              id="policy-file-new"
              ref={addFileRef}
              type="file"
              accept={FILE_ACCEPT}
              required
              className={FILE_INPUT_CLASS}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <Button type="submit" size="sm" disabled={busy === "add"} className="self-start">
            <PlusIcon size={14} />
            {busy === "add" ? "Uploading…" : "Upload policy"}
          </Button>
        </form>
      )}
    </>
  );

  if (variant === "mobile") return <div className="rounded-[4px] border border-border bg-card p-4">{content}</div>;
  return <Card className={className}>{content}</Card>;
}
