import { useState, type FormEvent } from "react";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { EventAnnouncement, EventTagItem } from "@/lib/events-catalog";

/** Writes a new post, or edits `editing` in place. */
export function PostForm({ tags, editing, onCancel, onSaved }: { tags: EventTagItem[]; editing?: EventAnnouncement; onCancel: () => void; onSaved: () => Promise<void> }) {
  const defaultTag = tags.find((t) => t.systemKey === "GENERAL") ?? tags[0];
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [tagId, setTagId] = useState(editing?.tagId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Falls back when nothing is chosen yet or the chosen tag was deleted.
  const selectedTagId = tags.some((t) => t.id === tagId) ? tagId : (defaultTag?.id ?? "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = JSON.stringify({ title: title.trim(), body: body.trim() || null, tagId: selectedTagId });
      if (editing) await apiFetch(`/api/events/${editing.id}`, { method: "PATCH", body: payload });
      else await apiFetch("/api/events", { method: "POST", body: payload });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      return;
    }
    await onSaved();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Title">
        <Input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} required autoFocus placeholder="e.g. Diwali celebration on Friday" />
      </Field>
      <Field label="Details (optional)">
        <Textarea
          aria-label="Details (optional)"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
          rows={4}
          placeholder="Add the time, place and anything else people should know."
        />
      </Field>
      {error && <Alert>{error}</Alert>}
      {tags.length === 0 && <Alert>Every post needs a tag. Add one under Manage tags first.</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-40">
          <Select aria-label="Tag" value={selectedTagId} onChange={(e) => setTagId(e.target.value)} required>
            {tags.length === 0 && <option value="">No tags yet</option>}
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !title.trim() || !selectedTagId}>
            {editing ? "Save changes" : "Post"}
          </Button>
        </div>
      </div>
    </form>
  );
}
