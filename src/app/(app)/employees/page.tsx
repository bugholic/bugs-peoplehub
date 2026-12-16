"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { apiFetch, errorMessage, peekApiCache } from "@/lib/api-client";
import { Alert, Avatar, Badge, Button, EmptyState, Input, PageHeader, Select, Spinner, Table } from "@/components/ui";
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
  accessRole: { id: string; name: string } | null;
  viewable: boolean;
};
type Lookups = { departments: { id: string; name: string }[]; accessRoles: { id: string; name: string }[] };

type EmployeeList = { items: Employee[]; total: number };
const listUrl = (q: string, departmentId = "", accessRoleId = "") =>
  `/api/employees?scope=directory&q=${encodeURIComponent(q)}&pageSize=100${departmentId ? `&departmentId=${departmentId}` : ""}${accessRoleId ? `&accessRoleId=${accessRoleId}` : ""}`;

export default function EmployeesPage() {
  // Seed from the cache (even if stale) so coming back to this page doesn't flash a spinner; the effect below revalidates.
  const [cached] = useState(() => peekApiCache<EmployeeList>(listUrl("")));
  const [items, setItems] = useState<Employee[]>(cached?.items ?? []);
  const [total, setTotal] = useState(cached?.total ?? 0);
  const [q, setQ] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [accessRoleId, setAccessRoleId] = useState("");
  const [lookups, setLookups] = useState<Lookups>(() => peekApiCache<Lookups>("/api/lookups") ?? { departments: [], accessRoles: [] });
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
    apiFetch<Lookups>("/api/lookups")
      .then(setLookups)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handle = setTimeout(() => {
      // Only show the spinner when there's nothing cached to show for this query.
      const url = listUrl(q, departmentId, accessRoleId);
      if (!peekApiCache(url)) setLoading(true);
      apiFetch<EmployeeList>(url)
        .then((res) => {
          setError(null);
          setItems(res.items);
          setTotal(res.total);
        })
        .catch((err) => setError(errorMessage(err)))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [q, departmentId, accessRoleId]);

  return (
    <div>
      <PageHeader
        title="Employees"
        description={`${total} active ${total === 1 ? "person" : "people"} ${q || departmentId || accessRoleId ? "match" : "in the directory"}`}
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

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <SearchIcon size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Search by name, code or email" value={q} onChange={(e) => setQ(e.target.value)} className="h-11 pl-10" aria-label="Search employees" />
        </div>
        {lookups.departments.length > 0 && (
          <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} aria-label="Filter by department" className="w-48">
            <option value="">All departments</option>
            {lookups.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        )}
        {lookups.accessRoles.length > 0 && (
          <Select value={accessRoleId} onChange={(e) => setAccessRoleId(e.target.value)} aria-label="Filter by role" className="w-48">
            <option value="">All roles</option>
            {lookups.accessRoles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState hint="Try a different name, code or email, or clear the filters.">No one matches{q ? ` “${q}”` : " these filters"}</EmptyState>
      ) : (
        <Table head={["Name", "Code", "Department", "Designation", "Role", "Status"]} minWidth={820}>
          {items.map((e) => (
            <tr key={e.id} className="group transition-colors hover:bg-muted">
              <td className="px-5 py-3.5">
                <Wrapper viewable={e.viewable} id={e.id}>
                  <Avatar name={`${e.firstName} ${e.lastName}`} size="sm" photoUrl={e.photoUrl} />
                  <span className="min-w-0">
                    <span className={`block font-semibold text-foreground ${e.viewable ? "group-hover:text-accent-foreground" : ""}`}>
                      {e.firstName} {e.lastName}
                    </span>
                    <span className="block truncate text-[13px] text-muted-foreground">{e.email}</span>
                  </span>
                </Wrapper>
              </td>
              <td className="px-5 py-3.5 font-mono text-[13px] text-foreground/80">{e.empCode}</td>
              <td className="px-5 py-3.5 text-foreground/80">{e.department?.name ?? "—"}</td>
              <td className="px-5 py-3.5 text-foreground/80">{e.designation?.name ?? "—"}</td>
              <td className="px-5 py-3.5 text-foreground/80">{e.accessRole?.name ?? "—"}</td>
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

/** Profiles only open for people inside the viewer's L1 visibility; everyone else is listed without a link. */
function Wrapper({ viewable, id, children }: { viewable: boolean; id: string; children: ReactNode }) {
  return viewable ? (
    <Link href={`/employees/${id}`} className="flex items-center gap-3">
      {children}
    </Link>
  ) : (
    <div className="flex items-center gap-3">{children}</div>
  );
}
