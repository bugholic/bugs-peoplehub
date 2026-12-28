"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { apiFetch, errorMessage, invalidateApiCache } from "@/lib/api-client";
import { Alert, Avatar, Badge, Button, Card, CardTitle, Field, Input, Select, Spinner } from "@/components/ui";
import { BriefcaseIcon, CalendarIcon, ClockIcon, ChevronLeftIcon, MailIcon, PhoneIcon, PinIcon, UsersIcon } from "@/components/icons";
import { formatDate } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { PhoneInput } from "@/components/phone-input";
import { LeaveBalancesCard } from "./leave-balances";
import { ProfileSections } from "./profile-sections";
import { useConfirm } from "@/components/confirm-dialog";

type Lookup = { id: string; name: string };
type Employee = {
  id: string;
  empCode: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  photoUrl: string | null;
  joinDate: string;
  status: "ACTIVE" | "INACTIVE";
  department: Lookup | null;
  designation: Lookup | null;
  location: Lookup | null;
  shift: { id: string; name: string; startTime: string; endTime: string } | null;
  reportingManager: { id: string; firstName: string; lastName: string } | null;
  hasLogin: boolean;
};

type DetailsDraft = { shiftId: string; departmentId: string; designationId: string; locationId: string; reportingManagerId: string };

const detailsOf = (e: Employee): DetailsDraft => ({
  shiftId: e.shift?.id ?? "",
  departmentId: e.department?.id ?? "",
  designationId: e.designation?.id ?? "",
  locationId: e.location?.id ?? "",
  reportingManagerId: e.reportingManager?.id ?? "",
});

export default function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [me, setMe] = useState<{ employeeId: string; permissions: string[] } | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [emp, meRes] = await Promise.all([
        apiFetch<Employee>(`/api/employees/${id}`),
        apiFetch<{ session: { employeeId: string; permissions: string[] }; organization: { bannerUrl: string | null } }>("/api/me"),
      ]);
      setEmployee(emp);
      setEmail(emp.email);
      setPhone(emp.phone ?? "");
      setMe(meRes.session);
      setBannerUrl(meRes.organization.bannerUrl);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const canEdit = me?.permissions.includes("employees.edit") ?? false;
  const canDeactivate = me?.permissions.includes("employees.deactivate") ?? false;
  const isSelf = me?.employeeId === id;
  const perms = me?.permissions ?? [];
  const canAdjustLeave = perms.includes("leave.adjust_balances");
  // Mirrors the API's rule (src/app/api/leave/balances/route.ts): self, org-wide leave rights, or the direct manager.
  const canViewLeave =
    isSelf ||
    canAdjustLeave ||
    perms.includes("leave.approve_all") ||
    (perms.includes("leave.approve_team") && employee?.reportingManager?.id === me?.employeeId);

  const fileRef = useRef<HTMLInputElement>(null);
  const [confirm, confirmDialog] = useConfirm();

  async function uploadPhoto(file: File | undefined) {
    if (!file) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const body = new FormData();
      body.append("file", file);
      // Plain fetch: apiFetch forces a JSON Content-Type, which breaks the multipart boundary.
      const res = await fetch(`/api/employees/${id}/photo`, { method: "PUT", body });
      invalidateApiCache(); // bypasses apiFetch, so drop the GET cache by hand
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? `Upload failed (${res.status})`);
      setEmployee((e) => (e ? { ...e, photoUrl: json.photoUrl } : e));
      setSuccess("Photo updated.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/employees/${id}/photo`, { method: "DELETE" });
      setEmployee((e) => (e ? { ...e, photoUrl: null } : e));
      setSuccess("Photo removed.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const [lookups, setLookups] = useState<{
    departments: Lookup[];
    designations: Lookup[];
    locations: Lookup[];
    shifts: { id: string; name: string; startTime: string; endTime: string; isDefault: boolean }[];
    managers: { id: string; name: string; empCode: string }[];
  } | null>(null);
  useEffect(() => {
    if (!canEdit) return;
    apiFetch<NonNullable<typeof lookups>>("/api/lookups").then(setLookups).catch(() => {});
  }, [canEdit]);
  const defaultShift = lookups?.shifts.find((s) => s.isDefault);

  // Details card: read-only until "Edit"; selects write to a local draft and nothing is
  // persisted until "Save" sends one PATCH with only the changed refs.
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsDraft, setDetailsDraft] = useState<DetailsDraft | null>(null);

  function startEditDetails() {
    if (!employee) return;
    setDetailsDraft(detailsOf(employee));
    setError(null);
    setSuccess(null);
    setEditingDetails(true);
  }

  function cancelEditDetails() {
    setEditingDetails(false);
    setDetailsDraft(null);
  }

  async function saveDetails() {
    if (!employee || !detailsDraft) return;
    const before = detailsOf(employee);
    const body: Record<string, string | null> = {};
    for (const k of Object.keys(detailsDraft) as (keyof DetailsDraft)[]) {
      if (detailsDraft[k] !== before[k]) body[k] = detailsDraft[k] || null;
    }
    if (Object.keys(body).length === 0) return cancelEditDetails();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const updated = await apiFetch<Employee>(`/api/employees/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      setEmployee(updated);
      setSuccess("shiftId" in body ? "Details saved. The shift change applies from the next check-in." : "Details saved.");
      cancelEditDetails();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const setDetail = (k: keyof DetailsDraft, v: string) => setDetailsDraft((d) => (d ? { ...d, [k]: v } : d));

  async function saveContact() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const body: Record<string, string | null> = { phone: phone || null };
      if (canEdit) body.email = email.trim();
      const updated = await apiFetch<Employee>(`/api/employees/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      setEmployee(updated);
      setEmail(updated.email);
      setPhone(updated.phone ?? "");
      setSuccess("Contact details saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function deactivate() {
    if (!(await confirm({ title: `Deactivate ${employee?.firstName ?? "this employee"}?`, description: "They will no longer be able to sign in. Their records are kept.", confirmLabel: "Deactivate", destructive: true }))) return;
    setSaving(true);
    try {
      const updated = await apiFetch<Employee>(`/api/employees/${id}`, { method: "DELETE" });
      setEmployee(updated);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Spinner />;
  if (!employee) return <Alert>{error ?? "This employee could not be found."}</Alert>;

  const fullName = `${employee.firstName} ${employee.lastName}`;
  const contactDirty = phone !== (employee.phone ?? "") || (canEdit && email.trim() !== employee.email);

  return (
    <div>
      {confirmDialog}
      <Link href="/employees" className="mb-5 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronLeftIcon size={16} />
        All employees
      </Link>

      {/* Profile header */}
      <div className="mb-6 overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="relative h-28 overflow-hidden bg-night sm:h-36">
          {bannerUrl ? (
            // Served by our auth-checked API route (private bucket), so next/image's optimizer can't fetch it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bannerUrl} alt="" className="size-full object-cover" />
          ) : (
            <>
              <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-primary/45 blur-3xl" />
              <div aria-hidden className="absolute left-1/3 top-6 size-24 rounded-full bg-marigold/25 blur-2xl" />
            </>
          )}
        </div>
        {/* relative: paints above the positioned banner; only the avatar overlaps it, the text stays below on bg-card */}
        <div className="relative flex flex-wrap items-end justify-between gap-4 px-6 pb-6">
          <div className="flex items-start gap-4">
            <Avatar name={fullName} size="xl" className="-mt-10 bg-card ring-4 ring-card" photoUrl={employee.photoUrl} />
            <div className="pt-3">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{fullName}</h1>
              <p className="text-foreground/80">
                {employee.designation?.name ?? "No designation"}
                {employee.department && <span className="text-muted-foreground"> in {employee.department.name}</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {(canEdit || isSelf) && (
              <>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => uploadPhoto(e.target.files?.[0])} />
                <Button variant="secondary" size="sm" disabled={saving} onClick={() => fileRef.current?.click()}>
                  {employee.photoUrl ? "Change photo" : "Add photo"}
                </Button>
                {employee.photoUrl && (
                  <Button variant="secondary" size="sm" disabled={saving} onClick={removePhoto}>
                    Remove
                  </Button>
                )}
              </>
            )}
            <Badge status={employee.status} />
            {canDeactivate && employee.status === "ACTIVE" && (
              <Button variant="secondary" size="sm" disabled={saving} onClick={deactivate} className="text-rose-600 dark:text-rose-400">
                Deactivate
              </Button>
            )}
          </div>
        </div>
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {success && <div className="mb-4"><Alert kind="success">{success}</Alert></div>}

      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardTitle
            action={
              canEdit &&
              lookups &&
              (editingDetails ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" disabled={saving} onClick={cancelEditDetails}>
                    Cancel
                  </Button>
                  <Button size="sm" disabled={saving} onClick={saveDetails}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="secondary" onClick={startEditDetails}>
                  Edit
                </Button>
              ))
            }
          >
            Details
          </CardTitle>
          <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <Detail icon={<BriefcaseIcon size={17} />} label="Employee code" value={<span className="font-mono">{employee.empCode}</span>} />
            {!(canEdit || isSelf) && (
              <>
                <Detail icon={<MailIcon size={17} />} label="Email" value={<a href={`mailto:${employee.email}`} className="hover:text-accent-foreground">{employee.email}</a>} />
                <Detail icon={<PhoneIcon size={17} />} label="Phone" value={employee.phone ? <a href={`tel:${employee.phone}`} className="hover:text-accent-foreground">{formatPhone(employee.phone)}</a> : "Not added"} />
              </>
            )}
            <Detail
              icon={<ClockIcon size={17} />}
              label="Shift"
              value={
                editingDetails && detailsDraft && lookups ? (
                  <Select aria-label="Shift" disabled={saving} value={detailsDraft.shiftId} onChange={(e) => setDetail("shiftId", e.target.value)} className="mt-1 h-9 max-w-64">
                    <option value="">{defaultShift ? `Default (${defaultShift.name})` : "No shift"}</option>
                    {lookups.shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {s.startTime}–{s.endTime}
                      </option>
                    ))}
                  </Select>
                ) : employee.shift ? (
                  shiftLabel(employee.shift)
                ) : (
                  "Default"
                )
              }
            />
            <Detail
              icon={<BriefcaseIcon size={17} />}
              label="Department"
              value={
                editingDetails && detailsDraft && lookups ? (
                  <Select aria-label="Department" disabled={saving} value={detailsDraft.departmentId} onChange={(e) => setDetail("departmentId", e.target.value)} className="mt-1 h-9 max-w-64">
                    <option value="">—</option>
                    {lookups.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  employee.department?.name ?? "—"
                )
              }
            />
            <Detail
              icon={<BriefcaseIcon size={17} />}
              label="Designation"
              value={
                editingDetails && detailsDraft && lookups ? (
                  <Select aria-label="Designation" disabled={saving} value={detailsDraft.designationId} onChange={(e) => setDetail("designationId", e.target.value)} className="mt-1 h-9 max-w-64">
                    <option value="">—</option>
                    {lookups.designations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  employee.designation?.name ?? "No designation"
                )
              }
            />
            <Detail
              icon={<PinIcon size={17} />}
              label="Location"
              value={
                editingDetails && detailsDraft && lookups ? (
                  <Select aria-label="Location" disabled={saving} value={detailsDraft.locationId} onChange={(e) => setDetail("locationId", e.target.value)} className="mt-1 h-9 max-w-64">
                    <option value="">—</option>
                    {lookups.locations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  employee.location?.name ?? "—"
                )
              }
            />
            <Detail
              icon={<UsersIcon size={17} />}
              label="Reports to"
              value={
                editingDetails && detailsDraft && lookups ? (
                  <Select
                    aria-label="Reporting manager"
                    disabled={saving}
                    value={detailsDraft.reportingManagerId}
                    onChange={(e) => setDetail("reportingManagerId", e.target.value)}
                    className="mt-1 h-9 max-w-64"
                  >
                    <option value="">—</option>
                    {lookups.managers
                      .filter((m) => m.id !== employee.id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.empCode})
                        </option>
                      ))}
                  </Select>
                ) : employee.reportingManager ? (
                  <Link href={`/employees/${employee.reportingManager.id}`} className="hover:text-accent-foreground">
                    {employee.reportingManager.firstName} {employee.reportingManager.lastName}
                  </Link>
                ) : (
                  "—"
                )
              }
            />
            <Detail icon={<CalendarIcon size={17} />} label="Joined" value={formatDate(employee.joinDate)} />
            <Detail icon={<BriefcaseIcon size={17} />} label="Account" value={employee.hasLogin ? "Joined" : "Not joined yet"} />
          </dl>
        </Card>

        {(canEdit || isSelf) && (
          <Card className="self-start">
            <CardTitle>Contact</CardTitle>
            {canEdit ? (
              <Field label="Email">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
            ) : (
              <Field label="Email">
                <a href={`mailto:${employee.email}`} className="text-sm font-medium hover:text-accent-foreground">
                  {employee.email}
                </a>
              </Field>
            )}
            <div className="mt-4">
              <Field label="Phone">
                <PhoneInput key={employee.phone ?? ""} value={phone} onChange={setPhone} />
              </Field>
            </div>
            <Button className="mt-4 w-full" disabled={saving || !contactDirty} onClick={saveContact}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </Card>
        )}

        <ProfileSections employeeId={employee.id} />

        {canViewLeave && <LeaveBalancesCard employeeId={employee.id} canAdjust={canAdjustLeave && !isSelf} />}
      </div>
    </div>
  );
}

function shiftLabel(shift: { name: string; startTime: string; endTime: string }) {
  const name = /^flexible\b/i.test(shift.name) ? "Flexible" : shift.name;
  return `${name} · ${shift.startTime}–${shift.endTime}`;
}

function Detail({ icon, label, value }: { icon: ReactNode; label: string; value: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground ring-1 ring-inset ring-border">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[13px] text-muted-foreground">{label}</dt>
        <dd className="truncate font-medium text-foreground">{value}</dd>
      </div>
    </div>
  );
}
