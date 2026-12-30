import { useState, type FormEvent } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { Alert, Button, Input } from "@/components/ui";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { EventTagItem } from "@/lib/events-catalog";

export function TagDialog({ open, onOpenChange, tags, onChanged }: { open: boolean; onOpenChange: (open: boolean) => void; tags: EventTagItem[]; onChanged: () => Promise<void> }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Manage tags</DialogTitle>
          <DialogDescription>Every post carries one tag. A tag can be deleted once no posts use it.</DialogDescription>
        </DialogHeader>
        <TagList tags={tags} onChanged={onChanged} />
      </DialogContent>
    </Dialog>
  );
}

function TagList({ tags, onChanged }: { tags: EventTagItem[]; onChanged: () => Promise<void> }) {
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  async function save(path: string, method: "POST" | "PATCH" | "DELETE", name?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, { method, body: name === undefined ? undefined : JSON.stringify({ name }) });
      await onChanged();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await save("/api/events/tags", "POST", newName.trim())) setNewName("");
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (renaming && (await save(`/api/events/tags/${renaming.id}`, "PATCH", renaming.name.trim()))) setRenaming(null);
  }

  async function remove(tag: EventTagItem) {
    if (await confirm({ title: `Delete the tag “${tag.name}”?`, confirmLabel: "Delete", destructive: true })) await save(`/api/events/tags/${tag.id}`, "DELETE");
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      {error && <Alert>{error}</Alert>}
      <ul className="divide-y divide-border">
        {tags.map((tag) => (
          <li key={tag.id} className="py-2">
            {renaming?.id === tag.id ? (
              <form onSubmit={rename} className="flex items-center gap-2">
                <Input aria-label="Tag name" value={renaming.name} onChange={(e) => setRenaming({ id: tag.id, name: e.target.value })} maxLength={40} required autoFocus />
                <Button type="submit" size="sm" disabled={busy || !renaming.name.trim()}>
                  Save
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(null)} disabled={busy}>
                  Cancel
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{tag.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {tag.announcementCount} {tag.announcementCount === 1 ? "post" : "posts"}
                </span>
                <Button variant="ghost" size="icon-sm" aria-label={`Rename ${tag.name}`} onClick={() => setRenaming({ id: tag.id, name: tag.name })} disabled={busy}>
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${tag.name}`}
                  onClick={() => void remove(tag)}
                  disabled={busy || tag.announcementCount > 0}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input aria-label="New tag name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New tag name" maxLength={40} />
        <Button type="submit" disabled={busy || !newName.trim()}>
          <Plus className="size-3.5" /> Add tag
        </Button>
      </form>
    </div>
  );
}
