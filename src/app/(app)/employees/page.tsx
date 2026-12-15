"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, errorMessage, peekApiCache } from "@/lib/api-client";
import { Alert, Avatar, Badge, Button, EmptyState, Input, PageHeader, Spinner, Table } from "@/components/ui";
import { PlusIcon, SearchIcon } from "@/components/icons";

type Employee = {
  id: string;
  empCode: string;
  firstName: string;
  lastName: string;
  email: string;
  photoUrl: string | null;
  status: "ACTIVE" | "INACTIVE";
  department: { name: string } | null;
  designation: { name: string } | null;
};

type EmployeeList = { items: Employee[]; total: number };
const listUrl = (q: string) => `/api/employees?q=${encodeURIComponent(q)}&pageSize=50`;

export default function EmployeesPage() {
  // Seed from the cache (even if stale) so coming back to this page doesn't flash a spinner; the effect below revalidates.
  const [cached] = useState(() => peekApiCache<EmployeeList>(listUrl("")));
  const [items, setItems] = useState<Employee[]>(cached?.items ?? []);
  const [total, setTotal] = useState(cached?.total ?? 0);
  const [q, setQ] = useState("");
  const [canCreate, setCanCreate] = useState(
    () => peekApiCache<{ session: { permissions: string[] } }>("/api/me")?.session.permissions.includes("employees.create") ?? false,
  );
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ session: { permissions: string[] } }>("/api/me")
      .then((me) => setCanCreate(me.session.permissions.includes("employees.create")))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      // Only show the spinner when there's nothing cached to show for this query.
      if (!peekApiCache(listUrl(q))) setLoading(true);
      apiFetch<EmployeeList>(listUrl(q))
        .then((res) => {
          setItems(res.items);
          setTotal(res.total);
        })
        .catch((err) => setError(errorMessage(err)))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [q]);

  return (
    <div>
      <PageHeader
        title="Employees"
        description={`${total} active ${total === 1 ? "person" : "people"} in the directory`}
        actions={
          canCreate && (
            <Link href="/employees/new">
              <Button>
                <PlusIcon size={16} />
                Add employee
              </Button>
            </Link>
          )
        }
      />

      <div className="relative mb-5 max-w-md">
        <SearchIcon size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Search by name, code or email" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-10" aria-label="Search employees" />
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState hint="Try a different name, employee code or email.">No one matches “{q}”</EmptyState>
      ) : (
        <Table head={["Name", "Code", "Department", "Designation", "Status"]} minWidth={720}>
          {items.map((e) => (
            <tr key={e.id} className="group transition-colors hover:bg-muted">
              <td className="px-5 py-3.5">
                <Link href={`/employees/${e.id}`} className="flex items-center gap-3">
                  <Avatar name={`${e.firstName} ${e.lastName}`} size="sm" photoUrl={e.photoUrl} />
                  <span className="min-w-0">
                    <span className="block font-semibold text-foreground group-hover:text-accent-foreground">
                      {e.firstName} {e.lastName}
                    </span>
                    <span className="block truncate text-[13px] text-muted-foreground">{e.email}</span>
                  </span>
                </Link>
              </td>
              <td className="px-5 py-3.5 font-mono text-[13px] text-foreground/80">{e.empCode}</td>
              <td className="px-5 py-3.5 text-foreground/80">{e.department?.name ?? "—"}</td>
              <td className="px-5 py-3.5 text-foreground/80">{e.designation?.name ?? "—"}</td>
              <td className="px-5 py-3.5">
                <Badge status={e.status} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
