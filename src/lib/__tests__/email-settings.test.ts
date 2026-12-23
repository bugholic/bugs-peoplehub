import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "org_test_email_settings";
// Who is making the request.
const who = { userId: "user_es_admin", orgId: ORG, orgRole: "org:admin" as string | null };
vi.mock("../request-auth", () => ({
  getRequestIdentity: async () => ({ userId: who.userId, organizationId: who.orgId, orgRole: who.orgRole, user: null }),
}));

const sendMail = vi.fn<(m: Record<string, unknown>) => Promise<object>>(async () => ({}));
const createTransport = vi.fn<(o: Record<string, unknown>) => { sendMail: typeof sendMail }>(() => ({ sendMail }));
vi.mock("nodemailer", () => ({ createTransport, default: { createTransport } }));

import { dbUnscoped, runAsOrganization } from "../db";
import { currentSender } from "../email/settings";
import { NOTIFICATION_CATALOG } from "../notification-catalog";
import { notify } from "../notifications";
import { emailSettingsSchema, emailTypesSchema } from "../validators";
import { DELETE, GET, PUT } from "@/app/api/organization/email/route";
import { POST as TEST } from "@/app/api/organization/email/test/route";
import { GET as TYPES_GET, PUT as TYPES_PUT } from "@/app/api/organization/email/types/route";

const ENV_KEYS = ["SECRETS_KEY", "EMAIL_PROVIDER", "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const ctx = { params: Promise.resolve({}) };
const put = (body: unknown) => PUT(new Request("http://x/api/organization/email", { method: "PUT", body: JSON.stringify(body) }), ctx);
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });
const GMAIL_NO_SECRET = { provider: "gmail", fromName: "Acme HR", fromEmail: "Acme.HR@gmail.com" };
const GMAIL = { ...GMAIL_NO_SECRET, password: "abcd efgh ijkl mnop" };

describe("emailSettingsSchema", () => {
  it("accepts each provider and rejects fields from another one", () => {
    expect(emailSettingsSchema.parse(GMAIL)).toMatchObject({ provider: "gmail", fromEmail: "acme.hr@gmail.com", enabled: true });
    expect(emailSettingsSchema.safeParse({ provider: "resend", fromEmail: "hr@acme.com", apiKey: "re_x" }).success).toBe(true);
    expect(emailSettingsSchema.safeParse({ provider: "smtp", fromEmail: "hr@acme.com", smtpHost: "smtp-relay.brevo.com", smtpPort: 587, smtpUser: "u" }).success).toBe(true);
    expect(emailSettingsSchema.safeParse({ ...GMAIL, smtpHost: "smtp.gmail.com" }).success).toBe(false);
    expect(emailSettingsSchema.safeParse({ provider: "smtp", fromEmail: "hr@acme.com", smtpHost: "http://x/", smtpPort: 587, smtpUser: "u" }).success).toBe(false);
    expect(emailSettingsSchema.safeParse({ provider: "postmark", fromEmail: "hr@acme.com" }).success).toBe(false);
  });
});

describe("emailTypesSchema", () => {
  it("accepts known notification types only and no extra fields", () => {
    expect(emailTypesSchema.safeParse({ disabled: [] }).success).toBe(true);
    expect(emailTypesSchema.safeParse({ disabled: ["LEAVE_APPROVED"] }).success).toBe(true);
    expect(emailTypesSchema.safeParse({ disabled: ["NOPE"] }).success).toBe(false);
    expect(emailTypesSchema.safeParse({ disabled: ["LEAVE_APPROVED"], extra: 1 }).success).toBe(false);
  });
});

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Uses a throwaway org and cleans up after itself.
describe.skipIf(!process.env.DATABASE_URL)("organization email settings (T9, against the DB)", () => {
  const cleanup = async () => {
    await dbUnscoped.emailSettings.deleteMany({ where: { organizationId: ORG } });
    await dbUnscoped.notification.deleteMany({ where: { organizationId: ORG } });
    await dbUnscoped.employee.deleteMany({ where: { organizationId: ORG } });
    await dbUnscoped.organization.deleteMany({ where: { id: ORG } });
  };
  const asRole = (orgRole: string) => Object.assign(who, { orgRole });

  beforeAll(async () => {
    await cleanup();
    await dbUnscoped.organization.create({ data: { id: ORG, slug: ORG, name: "Acme Settings Co", empPrefix: "ASC" } });
    await dbUnscoped.employee.create({
      data: { organizationId: ORG, empCode: "ES1", firstName: "Ada", lastName: "Admin", email: "ada@t.test", joinDate: new Date(), clerkUserId: "user_es_admin" },
    });
  });
  beforeEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
    process.env.SECRETS_KEY = "test-secrets-key-0123456789abcdef";
    asRole("org:admin");
  });
  afterEach(() => vi.clearAllMocks());
  afterAll(async () => {
    for (const k of ENV_KEYS) if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("is admin-only (org.email)", async () => {
    asRole("org:member");
    expect((await GET(new Request("http://x"), ctx)).status).toBe(403);
    expect((await put(GMAIL)).status).toBe(403);
    expect((await TEST(new Request("http://x", { method: "POST" }), ctx)).status).toBe(403);
    expect((await TYPES_GET(new Request("http://x"), ctx)).status).toBe(403);
    expect((await TYPES_PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ disabled: [] }) }), ctx)).status).toBe(403);
  });

  it("starts unset; a test has nowhere to send from (409)", async () => {
    expect(await json(await GET(new Request("http://x"), ctx))).toEqual({ status: 200, body: { settings: null, platformDefault: false } });
    const res = await json(await TEST(new Request("http://x", { method: "POST" }), ctx));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_NOT_CONFIGURED");
  });

  it("needs a secret the first time, and SECRETS_KEY to store it", async () => {
    expect((await json(await put(GMAIL_NO_SECRET))).body.error.code).toBe("SECRET_REQUIRED");
    delete process.env.SECRETS_KEY;
    const res = await json(await put(GMAIL));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SECRETS_KEY_MISSING");
  });

  it("saves Gmail encrypted, never returns the secret, and sends with Google's SMTP settings", async () => {
    const res = await json(await put(GMAIL));
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({ provider: "gmail", enabled: true, fromName: "Acme HR", fromEmail: "acme.hr@gmail.com", smtpHost: null, lastError: null });
    expect(JSON.stringify(res.body)).not.toMatch(/abcd|secret|password/i);

    const row = await dbUnscoped.emailSettings.findUniqueOrThrow({ where: { organizationId: ORG } });
    expect(row.secret).not.toContain("abcdefghijklmnop");

    const sent = await json(await TEST(new Request("http://x", { method: "POST" }), ctx));
    expect(sent).toEqual({ status: 200, body: { sentTo: "ada@t.test", provider: "gmail" } });
    expect(createTransport).toHaveBeenCalledWith({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: "acme.hr@gmail.com", pass: "abcdefghijklmnop" } });
    expect(sendMail.mock.calls[0][0]).toMatchObject({ from: '"Acme HR" <acme.hr@gmail.com>', to: "ada@t.test", subject: "Test email from PeopleHub" });
    expect((await json(await GET(new Request("http://x"), ctx))).body.settings.lastTestedAt).not.toBeNull();
  });

  it("keeps the saved secret when it's left blank, but not across a provider change", async () => {
    expect((await put({ ...GMAIL_NO_SECRET, fromName: "Acme People" })).status).toBe(200);
    const sender = await runAsOrganization(ORG, currentSender);
    expect(sender?.config).toMatchObject({ provider: "gmail", pass: "abcdefghijklmnop", from: '"Acme People" <acme.hr@gmail.com>' });

    expect((await json(await put({ provider: "resend", fromEmail: "hr@acme.com" }))).body.error.code).toBe("SECRET_REQUIRED");
  });

  it("records a refused test as lastError (502), and clears it after a good one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(new Error("Invalid login: 535-5.7.8 Username and Password not accepted"));
    const res = await json(await TEST(new Request("http://x", { method: "POST" }), ctx));
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual({ code: "EMAIL_SEND_FAILED", message: "Invalid login: 535-5.7.8 Username and Password not accepted" });
    expect((await json(await GET(new Request("http://x"), ctx))).body.settings.lastError).toContain("535-5.7.8");

    expect((await TEST(new Request("http://x", { method: "POST" }), ctx)).status).toBe(200);
    expect((await json(await GET(new Request("http://x"), ctx))).body.settings.lastError).toBeNull();
  });

  it("saves any SMTP service, defaulting TLS from the port", async () => {
    const res = await json(await put({ provider: "smtp", fromEmail: "hr@acme.com", smtpHost: "smtp-relay.brevo.com", smtpPort: 587, smtpUser: "brevo-login", password: "xsmtpsib-123" }));
    expect(res.body.settings).toMatchObject({ provider: "smtp", smtpHost: "smtp-relay.brevo.com", smtpPort: 587, smtpSecure: false, smtpUser: "brevo-login" });
    const sender = await runAsOrganization(ORG, currentSender);
    expect(sender?.config).toEqual({ provider: "smtp", from: "hr@acme.com", host: "smtp-relay.brevo.com", port: 587, secure: false, user: "brevo-login", pass: "xsmtpsib-123" });
  });

  it("notify() emails through the organization's sender and surfaces delivery failures on Settings", async () => {
    const ada = (await dbUnscoped.employee.findFirstOrThrow({ where: { organizationId: ORG } })).id;
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValueOnce(new Error("421 Too many messages"));
    // Outside a request scope after() throws, so notify() sends inline: the outcome is visible right away.
    expect(await runAsOrganization(ORG, () => notify([ada], { type: "LEAVE_APPROVED", title: "Your Casual Leave was approved", link: "/leave" }))).toBe(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ from: "hr@acme.com", to: "ada@t.test", subject: "Your Casual Leave was approved" });
    expect((await dbUnscoped.emailSettings.findUniqueOrThrow({ where: { organizationId: ORG } })).lastError).toBe("421 Too many messages");

    await runAsOrganization(ORG, () => notify([ada], { type: "LEAVE_APPROVED", title: "Again" }));
    expect((await dbUnscoped.emailSettings.findUniqueOrThrow({ where: { organizationId: ORG } })).lastError).toBeNull();
    await dbUnscoped.notification.deleteMany({ where: { organizationId: ORG } });
  });

  it("an action turned off on Settings sends no email but still creates the notification", async () => {
    const ada = (await dbUnscoped.employee.findFirstOrThrow({ where: { organizationId: ORG } })).id;
    const putTypes = (body: unknown) => TYPES_PUT(new Request("http://x/api/organization/email/types", { method: "PUT", body: JSON.stringify(body) }), ctx);

    const initial = await json(await TYPES_GET(new Request("http://x"), ctx));
    expect(initial.status).toBe(200);
    expect(initial.body.types).toHaveLength(NOTIFICATION_CATALOG.length);
    expect(initial.body.types.every((t: { enabled: boolean }) => t.enabled)).toBe(true);

    const saved = await json(await putTypes({ disabled: ["LEAVE_APPROVED"] }));
    expect(saved.status).toBe(200);
    expect(saved.body.types).toMatchObject([
      { type: "LEAVE_SUBMITTED", enabled: true },
      { type: "LEAVE_APPROVED", enabled: false },
    ]);

    sendMail.mockClear();
    expect(await runAsOrganization(ORG, () => notify([ada], { type: "LEAVE_APPROVED", title: "Muted" }))).toBe(1);
    expect(sendMail).not.toHaveBeenCalled();
    expect(await dbUnscoped.notification.count({ where: { organizationId: ORG, type: "LEAVE_APPROVED" } })).toBe(1);

    await runAsOrganization(ORG, () => notify([ada], { type: "LEAVE_SUBMITTED", title: "Still emailed" }));
    expect(sendMail).toHaveBeenCalledTimes(1);

    expect((await json(await putTypes({ disabled: [] }))).body.types.every((t: { enabled: boolean }) => t.enabled)).toBe(true);
    expect((await dbUnscoped.organization.findUniqueOrThrow({ where: { id: ORG } })).emailDisabledTypes).toEqual([]);
    await dbUnscoped.notification.deleteMany({ where: { organizationId: ORG } });
  });

  it("disabled means no email, even with a server default; unreadable credentials stop it too", async () => {
    Object.assign(process.env, { EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "platform@gmail.com", SMTP_PASS: "p" });
    await put({ ...GMAIL, enabled: false });
    expect(await runAsOrganization(ORG, currentSender)).toBeNull();
    expect((await TEST(new Request("http://x", { method: "POST" }), ctx)).status).toBe(409);

    await put(GMAIL);
    process.env.SECRETS_KEY = "a-different-key-after-rotation-xyz";
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runAsOrganization(ORG, currentSender)).toBeNull(); // not the platform sender
    process.env.SECRETS_KEY = "test-secrets-key-0123456789abcdef";
    expect((await json(await GET(new Request("http://x"), ctx))).body.settings.lastError).toMatch(/can't be read/);
  });

  it("removing it falls back to the server default sender", async () => {
    Object.assign(process.env, { EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "platform@gmail.com", SMTP_PASS: "p" });
    expect((await DELETE(new Request("http://x", { method: "DELETE" }), ctx)).status).toBe(204);
    expect((await json(await GET(new Request("http://x"), ctx))).body).toEqual({ settings: null, platformDefault: true });
    expect(await runAsOrganization(ORG, currentSender)).toMatchObject({ source: "default", config: { user: "platform@gmail.com" } });
  });
});
