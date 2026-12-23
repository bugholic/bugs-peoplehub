"use client";

import { useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Alert, Avatar, Button, Card, CardTitle, Select } from "@/components/ui";
import { useConfirm } from "@/components/confirm-dialog";

type Member = { userId: string; name: string; email: string; role: string; isOwner: boolean; isSelf: boolean };

const ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", MANAGER: "Manager", EMPLOYEE: "Employee" };

/** Everyone in the organization; admins can change roles and remove people. */
export function MembersList({ canManage }: { canManage: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [reload, setReload] = useState(0);

  useEffect(() => {
    apiFetch<{ members: Member[] }>("/api/organization/members", { cache: "no-store" })
      .then((r) => setMembers(r.members))
      .catch((e) => setError(errorMessage(e)));
  }, [reload]);

  async function change(url: string, init: RequestInit) {
    setError(null);
    try {
      await apiFetch(url, init);
    } catch (e) {
      setError(errorMessage(e));
    }
    setReload((n) => n + 1);
  }

  async function remove(m: Member) {
    const ok = await confirm({
      title: `Remove ${m.name || m.email}?`,
      description: "They lose access to this organization. Their employee record is kept.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (ok) await change(`/api/organization/members?userId=${encodeURIComponent(m.userId)}`, { method: "DELETE" });
  }

  return (
    <Card className="mb-6 max-w-3xl">
      <CardTitle>Members</CardTitle>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      <ul className="divide-y">
        {members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 py-3">
            <Avatar name={m.name || m.email} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{m.name || m.email}</p>
              <p className="truncate text-xs text-muted-foreground">{m.email}</p>
            </div>
            {canManage && !m.isOwner && !m.isSelf ? (
              <>
                <Select
                  value={m.role}
                  aria-label={`Role for ${m.name}`}
                  className="w-32"
                  onChange={(e) => change("/api/organization/members", { method: "PATCH", body: JSON.stringify({ userId: m.userId, role: e.target.value }) })}
                >
                  {Object.entries(ROLE_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
                <Button type="button" variant="secondary" size="sm" onClick={() => remove(m)}>Remove</Button>
              </>
            ) : (
              <span className="text-sm text-muted-foreground">{m.isOwner ? "Owner" : ROLE_LABEL[m.role]}</span>
            )}
          </li>
        ))}
      </ul>
      {confirmDialog}
    </Card>
  );
}
