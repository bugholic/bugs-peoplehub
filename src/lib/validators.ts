import { z } from "zod";
import { isIsoDate, isValidTimeZone } from "./dates";
import { isValidWeekOff, normalizeWeekOff } from "./week-off";
import { badRequest } from "./errors";
import { isPermission } from "./permissions";
import { normalizePhone } from "./phone";
import { BLOOD_GROUPS, EMPLOYMENT_TYPES, GENDERS, MARITAL_STATUSES } from "./profile-fields";
import { NOTIFICATION_TYPES } from "./notification-catalog";
import { ACTIVITY_CATEGORY_KEYS, ACTIVITY_SOURCES } from "./activity-catalog";

const isoDate = z.string().refine(isIsoDate, "Must be a date in YYYY-MM-DD format");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Must be a time in HH:mm format");
const id = z.string().min(1);

/** Accepts any common format; stores E.164. A number without a country code gets +91 (see lib/phone.ts). */
const phone = z
  .string()
  .max(30)
  .nullable()
  .transform((v, ctx) => {
    try {
      return normalizePhone(v);
    } catch (e) {
      ctx.addIssue({ code: "custom", message: (e as Error).message });
      return z.NEVER;
    }
  });

export const employeeCreateSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  email: z.email(),
  phone: phone.optional(),
  joinDate: isoDate,
  departmentId: id.optional().nullable(),
  designationId: id.optional().nullable(),
  locationId: id.optional().nullable(),
  reportingManagerId: id.optional().nullable(),
  // null = the organization default shift
  shiftId: id.optional().nullable(),
});

// Roles live on the organization membership, not on the employee record.
export const employeeUpdateSchema = employeeCreateSchema.partial().extend({
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

/** Fields an employee may change on their own profile. */
export const selfUpdateSchema = z.object({ phone }).strict();

// ---- Extended profile (T20). Every field may be null to clear it; send only the fields to change. ----
const optText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable();
/** Upper-cased, spaces and dashes removed, then matched against `re`. "" clears. */
const idNumber = (re: RegExp, what: string) =>
  z
    .string()
    .max(40)
    .transform((v) => v.replace(/[\s-]/g, "").toUpperCase())
    .refine((v) => v === "" || re.test(v), `Not a valid ${what}`)
    .transform((v) => v || null)
    .nullable();

export const employeeProfileSchema = z
  .object({
    dateOfBirth: isoDate.refine((d) => d < new Date().toISOString().slice(0, 10), "Must be in the past").nullable(),
    gender: z.enum(GENDERS).nullable(),
    maritalStatus: z.enum(MARITAL_STATUSES).nullable(),
    bloodGroup: z.enum(BLOOD_GROUPS).nullable(),
    nationality: optText(60),
    personalEmail: z.union([z.literal("").transform(() => null), z.email().max(120)]).nullable(),
    currentAddress: optText(300),
    permanentAddress: optText(300),

    emergencyName: optText(100),
    emergencyRelation: optText(50),
    emergencyPhone: phone,

    employmentType: z.enum(EMPLOYMENT_TYPES).nullable(),
    probationEndDate: isoDate.nullable(),
    noticePeriodDays: z.number().int().min(0).max(365).nullable(),

    panNumber: idNumber(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN (like ABCDE1234F)"),
    aadhaarNumber: idNumber(/^\d{12}$/, "Aadhaar number (12 digits)"),
    passportNumber: idNumber(/^[A-Z0-9]{6,9}$/, "passport number"),
    bankAccountName: optText(100),
    bankName: optText(100),
    bankAccountNumber: idNumber(/^\d{6,20}$/, "account number (6-20 digits)"),
    bankIfsc: idNumber(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC (like HDFC0001234)"),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const employeeListQuery = z.object({
  q: z.string().trim().optional(),
  departmentId: id.optional(),
  locationId: id.optional(),
  accessRoleId: id.optional(),
  // "directory" = every employee in the organization (the Employees tab); default = L1 visibility.
  scope: z.enum(["visible", "directory"]).default("visible"),
  status: z.enum(["ACTIVE", "INACTIVE", "ALL"]).default("ACTIVE"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const leaveApplySchema = z.object({
  leaveTypeId: id,
  fromDate: isoDate,
  toDate: isoDate,
  dayPart: z.enum(["FULL", "FIRST_HALF", "SECOND_HALF"]).default("FULL"),
  reason: z.string().trim().min(3).max(500),
});

/** Combined leave: one date range split across leave types, in order (full days only). */
export const leaveCombinedApplySchema = z.object({
  fromDate: isoDate,
  toDate: isoDate,
  reason: z.string().trim().min(3).max(500),
  parts: z
    .array(z.object({ leaveTypeId: id, days: z.number().int().min(1).max(366) }))
    .min(2, "A combined leave needs at least two leave types")
    .max(5),
});

export const leavePreviewQuery = leaveApplySchema.omit({ reason: true });

export const leaveListQuery = z.object({
  scope: z.enum(["mine", "team", "all"]).default("mine"),
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

// First day back at work (everything from here on is released); optional note shown to the employee on a revoke.
export const leaveShortenSchema = z.object({ returnOn: isoDate, note: z.string().trim().max(500).optional() }).strict();

export const decisionSchema = z.object({ note: z.string().trim().max(500).optional() });

const leaveTypeFields = {
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().min(1).max(10).toUpperCase(),
  annualQuota: z.number().min(0).max(365),
  paid: z.boolean(),
  carryForward: z.boolean(),
  // Cap on unused days carried into the next year; null = no cap. Only used when carryForward is on.
  maxCarryForward: z.number().min(0).max(365).multipleOf(0.5).nullable(),
  allowHalfDay: z.boolean(),
};

export const leaveTypeSchema = z.object({
  ...leaveTypeFields,
  paid: leaveTypeFields.paid.default(true),
  carryForward: leaveTypeFields.carryForward.default(false),
  maxCarryForward: leaveTypeFields.maxCarryForward.default(null),
  allowHalfDay: leaveTypeFields.allowHalfDay.default(true),
});

// Built from the default-free fields: `.partial()` keeps a field's `.default()`, which
// would silently reset e.g. `paid` to true on every partial edit.
export const leaveTypeUpdateSchema = z.object(leaveTypeFields).partial().strict();

export const holidaySchema = z.object({
  date: isoDate,
  name: z.string().trim().min(1).max(100),
  locationId: id.nullable().optional(),
});

export const policyCreateSchema = z.object({ title: z.string().trim().min(1).max(150) }).strict();
export const policyUpdateSchema = z.object({ title: z.string().trim().min(1).max(150).optional() }).strict();

// ---- Events ----
const eventMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Must be YYYY-MM");
export const eventsQuery = z.object({ month: eventMonth.optional() });
export const eventAnnouncementCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    body: z.string().trim().max(2000).transform((v) => v || null).nullable().optional(),
    tagId: id,
  })
  .strict();
export const eventAnnouncementUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(150).optional(),
    body: z.string().trim().max(2000).transform((v) => v || null).nullable().optional(),
    tagId: id.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const eventTagSchema = z.object({ name: z.string().trim().min(1).max(40) }).strict();

export const monthQuery = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Must be YYYY-MM"),
  employeeId: id.optional(),
});

export const regularizationSchema = z.object({
  date: isoDate,
  checkIn: hhmm,
  checkOut: hhmm,
  reason: z.string().trim().min(3).max(500),
});

export const regularizationListQuery = z.object({
  scope: z.enum(["mine", "team"]).default("mine"),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

export const punchLocationSchema = z.object({
  latitude,
  longitude,
  accuracy: z.number().min(0).optional(),
});

/**
 * Punch body: a location (both coordinates or neither) plus, from the mobile offline outbox, a client-generated
 * `clientId` (idempotency key) and `occurredAt` (when the user actually tapped; the server clamps it, see resolvePunchTime).
 */
const punchBodySchema = z
  .object({
    latitude: latitude.optional(),
    longitude: longitude.optional(),
    accuracy: z.number().min(0).optional(),
    clientId: z.uuid().optional(),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((b) => (b.latitude === undefined) === (b.longitude === undefined), "latitude and longitude go together");

export type PunchRequest = {
  location: { latitude: number; longitude: number; accuracy?: number } | null;
  clientId: string | null;
  occurredAt: Date | null;
};

/** The punch body is optional: no body means no location, no client id and server time. */
export async function readPunch(req: Request): Promise<PunchRequest> {
  const text = await req.text();
  if (!text.trim()) return { location: null, clientId: null, occurredAt: null };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest("Body must be valid JSON");
  }
  const parsed = punchBodySchema.parse(body);
  return {
    location:
      parsed.latitude !== undefined && parsed.longitude !== undefined
        ? { latitude: parsed.latitude, longitude: parsed.longitude, accuracy: parsed.accuracy }
        : null,
    clientId: parsed.clientId ?? null,
    occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : null,
  };
}

const timeZone = z.string().refine(isValidTimeZone, "Must be an IANA time zone, e.g. Asia/Kolkata");

// Week-off pattern (src/lib/week-off.ts), stored canonical.
const weekOff = z
  .string()
  .max(100)
  .refine(isValidWeekOff, "Pattern like \"0,6\" or \"0,6#2,6#4\" (0 = Sunday); at least one weekday must stay working")
  .transform(normalizeWeekOff);

const hhmmOrNull = hhmm.nullable();

export const attendanceEditSchema = z
  .object({
    employeeId: z.string().min(1),
    date: isoDate,
    // Both set = the day's times (employee's zone; check-out <= check-in = next day); both null = clear the day.
    checkIn: hhmmOrNull,
    checkOut: hhmmOrNull,
    reason: z.string().trim().min(3).max(500),
  })
  .strict()
  .refine((v) => (v.checkIn === null) === (v.checkOut === null), { message: "Set both times, or neither to clear the day", path: ["checkOut"] });

export const attendanceImportSchema = z
  .object({
    csv: z.string().min(1).max(500_000),
    dryRun: z.boolean().default(true),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const attendanceEditsQuery = z.object({ employeeId: z.string().min(1), month: z.string().regex(/^\d{4}-\d{2}$/).optional() });

export const organizationSettingsSchema = z
  .object({
    timeZone,
    weekOff,
    calendarEnabled: z.boolean(),
    // First month of the company's year cycle (src/lib/year-cycle.ts): 1 = January-December, 4 = April-March.
    yearStartMonth: z.number().int().min(1, "Pick a month from 1 (January) to 12 (December)").max(12, "Pick a month from 1 (January) to 12 (December)"),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

// Organization profile (Organization management page): the display name, shared with Better Auth's organization row.
export const organizationProfileSchema = z.object({ name: z.string().trim().min(2, "Enter at least 2 characters").max(100) }).strict();

// Organization email sender (src/lib/email/settings.ts). Secrets may be omitted to keep the saved one.
const senderFields = {
  enabled: z.boolean().default(true),
  fromName: z.string().trim().max(100).nullish().transform((v) => v || null),
  fromEmail: z.email().trim().toLowerCase(),
};
const secret = z.string().trim().min(1).max(2000).optional();
export const emailSettingsSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("gmail"), ...senderFields, password: secret }).strict(),
  z.object({ provider: z.literal("resend"), ...senderFields, apiKey: secret }).strict(),
  z
    .object({
      provider: z.literal("smtp"),
      ...senderFields,
      smtpHost: z.string().trim().min(1).max(255).regex(/^[a-z0-9.-]+$/i, "Must be a host name, e.g. smtp.example.com"),
      smtpPort: z.number().int().min(1).max(65535),
      smtpSecure: z.boolean().optional(),
      smtpUser: z.string().trim().min(1).max(255),
      password: secret,
    })
    .strict(),
]);
export type EmailSettingsInput = z.infer<typeof emailSettingsSchema>;

/** Notification types whose email is turned off for the organization (Settings -> Email). */
export const emailTypesSchema = z.object({ disabled: z.array(z.enum(NOTIFICATION_TYPES)).max(NOTIFICATION_TYPES.length) }).strict();

export const locationCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  // null = the organization's zone
  timeZone: timeZone.nullable().optional(),
  // null = the organization's week-off pattern
  weekOff: weekOff.nullable().optional(),
  latitude: latitude.nullable().optional(),
  longitude: longitude.nullable().optional(),
  radiusMeters: z.number().int().min(20).max(5000).default(200),
});

export const locationUpdateSchema = locationCreateSchema.partial().extend({
  // Redeclared without `.default(...)`, as in employeeUpdateSchema.
  radiusMeters: z.number().int().min(20).max(5000).optional(),
});

const shiftFields = {
  name: z.string().trim().min(1).max(60),
  startTime: hhmm,
  endTime: hhmm,
  graceMinutes: z.number().int().min(0).max(240),
  halfDayMinutes: z.number().int().min(0).max(24 * 60),
  fullDayMinutes: z.number().int().min(1).max(24 * 60),
  isDefault: z.boolean(),
};
export const shiftCreateSchema = z
  .object(shiftFields)
  .extend({
    graceMinutes: shiftFields.graceMinutes.default(15),
    halfDayMinutes: shiftFields.halfDayMinutes.default(240),
    fullDayMinutes: shiftFields.fullDayMinutes.default(480),
    isDefault: shiftFields.isDefault.default(false),
  })
  .strict();
// Built from the default-free fields: .partial() would keep the defaults and overwrite on PATCH.
export const shiftUpdateSchema = z.object(shiftFields).partial().strict();

export const remoteRequestListQuery = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export function parseQuery<T extends z.ZodType>(schema: T, req: Request): z.infer<T> {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  return schema.parse(params);
}

export const nameSchema = z.object({ name: z.string().trim().min(1).max(80) });

// Company email domain for join-by-domain (src/lib/domain-join.ts). null stops it.
export const emailDomainSchema = z.object({ emailDomain: z.string().max(253).nullable() }).strict();

export const addMemberSchema = z.object({
  email: z.email(),
  role: z.enum(["ADMIN", "MANAGER", "EMPLOYEE"]).default("EMPLOYEE"),
});

/** Platform console: assign an organization admin by email. */
export const assignAdminSchema = z.object({ email: z.string().trim().pipe(z.email()) }).strict();

/** Platform console: the organization's name, retyped to confirm its deletion. */
export const deleteOrganizationSchema = z.object({ confirmName: z.string().max(200) }).strict();

export const accessRoleSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).nullable().optional(),
  // Unknown keys are rejected rather than silently dropped, so a typo can't look like it saved.
  permissions: z.array(z.string().refine(isPermission, "Unknown permission")).max(100),
});

export const accessRoleUpdateSchema = accessRoleSchema.partial();

/** Permissions for a built-in org role (PUT /api/roles/defaults); `null` puts back the factory default. */
export const builtInRoleSchema = z.object({
  role: z.enum(["MANAGER", "EMPLOYEE"]),
  permissions: z.array(z.string().refine(isPermission, "Unknown permission")).max(100).nullable(),
});

export const assignAccessRoleSchema = z.object({ accessRoleId: id.nullable() });

export const balanceAdjustmentSchema = z.object({
  employeeId: id,
  leaveTypeId: id,
  year: z.number().int().min(2000).max(2100),
  // Signed: positive credits, negative debits. Half-day granularity.
  days: z
    .number()
    .min(-365)
    .max(365)
    .multipleOf(0.5)
    .refine((n) => n !== 0, "An adjustment can't be zero days"),
  reason: z.string().trim().min(3).max(500),
});

export const balanceAdjustmentListQuery = z.object({
  employeeId: id.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export const notificationListQuery = z.object({
  unread: z.enum(["true", "false"]).optional().transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const activityListQuery = z
  .object({
    category: z.enum(ACTIVITY_CATEGORY_KEYS).optional(),
    source: z.enum(ACTIVITY_SOURCES).optional(),
    employeeId: id.optional(),
    q: z.string().trim().max(100).optional(),
    from: isoDate.optional(),
    to: isoDate.optional(),
    cursor: id.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { path: ["to"], message: "Must not be before the start date" });

/** `ids` omitted = mark all read. */
export const notificationReadSchema = z.object({ ids: z.array(id).min(1).max(200).optional() }).strict();

const expoPushToken = z.string().max(200).regex(/^Expo(nent)?PushToken\[[^\]\s]+\]$/, "Not an Expo push token");
export const pushDeviceSchema = z.object({ token: expoPushToken, platform: z.enum(["android", "ios"]) }).strict();

// ---- Platform console: plans and subscriptions (managed outside any organization) ----

const planSlug = z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and dashes");

// Base without defaults so planUpdateSchema (partial) never resurrects one on a PATCH.
const planBase = z.object({
  slug: planSlug,
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).nullable().optional(),
  price: z.coerce.number().min(0).max(10_000_000),
  currency: z.string().trim().min(1).max(8),
  durationDays: z.coerce.number().int().min(1).max(3650),
  // Validated against the catalog in the route (unknown keys are dropped with sanitizeModules).
  modules: z.array(z.string()).max(50),
  maxEmployees: z
    .union([z.literal("").transform(() => null), z.coerce.number().int().min(1).max(1_000_000), z.null()])
    .optional(),
  active: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(1000),
});

export const planSchema = planBase.extend({
  currency: planBase.shape.currency.default("INR"),
  modules: planBase.shape.modules.default([]),
  active: planBase.shape.active.default(true),
  sortOrder: planBase.shape.sortOrder.default(0),
});

export const planUpdateSchema = planBase.partial();

export const subscriptionActionSchema = z.object({
  action: z.enum(["activate", "renew", "extend", "change_plan", "deactivate", "reactivate"]),
  planId: id.nullable().optional(),
  days: z.number().int().min(1).max(3650).nullable().optional(),
  // ISO instant; null means "use the plan's duration".
  expiresAt: z.string().trim().max(40).nullable().optional(),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
  paymentReference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});
