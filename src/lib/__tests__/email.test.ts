import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_email";
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ organizationId: ORG }) }));

const sendMail = vi.fn(async () => ({}));
const createTransport = vi.fn(() => ({ sendMail }));
vi.mock("nodemailer", () => ({ createTransport, default: { createTransport } }));

import { appOrigin, emailConfig, formatFrom, sendEmail, trySendEmail } from "../email";
import { notificationEmail } from "../email/templates";
import { db, dbUnscoped } from "../db";
import { notificationEmails } from "../notifications";

const SMTP = { EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.gmail.com", SMTP_USER: "hr@gmail.com", SMTP_PASS: "abcd efgh ijkl mnop" };
const RESEND = { EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test", EMAIL_FROM: "PeopleHub <hr@acme.com>" };
const msg = { to: "a@b.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

afterEach(() => vi.clearAllMocks());

describe("emailConfig", () => {
  it("is off when EMAIL_PROVIDER is unset, unknown or incomplete", () => {
    expect(emailConfig({})).toBeNull();
    expect(emailConfig({ EMAIL_PROVIDER: "postmark" })).toBeNull();
    expect(emailConfig({ EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.gmail.com" })).toBeNull();
    expect(emailConfig({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x" })).toBeNull(); // no EMAIL_FROM
  });

  it("smtp defaults to port 465 over TLS, from = SMTP_USER, and strips spaces from an App Password", () => {
    expect(emailConfig(SMTP)).toEqual({ provider: "smtp", from: "hr@gmail.com", host: "smtp.gmail.com", port: 465, secure: true, user: "hr@gmail.com", pass: "abcdefghijklmnop" });
    expect(emailConfig({ ...SMTP, SMTP_PORT: "587", EMAIL_FROM: "PeopleHub <hr@gmail.com>" })).toMatchObject({ port: 587, secure: false, from: "PeopleHub <hr@gmail.com>" });
  });
});

describe("sendEmail", () => {
  it("is a no-op returning false when email is off", async () => {
    expect(await sendEmail(msg, null)).toBe(false);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("sends over SMTP with the configured sender", async () => {
    expect(await sendEmail(msg, emailConfig(SMTP))).toBe(true);
    expect(createTransport).toHaveBeenCalledWith({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: "hr@gmail.com", pass: "abcdefghijklmnop" } });
    expect(sendMail).toHaveBeenCalledWith({ from: "hr@gmail.com", ...msg });
  });

  it("reports the reason instead of throwing when SMTP rejects it", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    sendMail.mockRejectedValueOnce(new Error("535 Username and Password not accepted"));
    expect(await trySendEmail(emailConfig(SMTP)!, msg)).toEqual({ ok: false, error: "535 Username and Password not accepted" });
  });

  it("posts to the Resend API", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("{}", { status: 200 }));
    expect(await sendEmail(msg, emailConfig(RESEND))).toBe(true);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init?.body as string)).toEqual({ from: "PeopleHub <hr@acme.com>", to: ["a@b.test"], subject: "Hi", html: "<p>Hi</p>", text: "Hi" });

    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: "The acme.com domain is not verified" }), { status: 403 }));
    expect(await trySendEmail(emailConfig(RESEND)!, msg)).toEqual({ ok: false, error: "Resend refused it (403): The acme.com domain is not verified" });
    fetch.mockRestore();
  });
});

describe("formatFrom", () => {
  it("quotes the display name and drops characters that could break the header", () => {
    expect(formatFrom("hr@acme.com", "Acme HR")).toBe('"Acme HR" <hr@acme.com>');
    expect(formatFrom("hr@acme.com", 'Evil" <x@y.z>\r\nBcc: a@b')).toBe('"Evil x@y.zBcc: a@b" <hr@acme.com>');
    expect(formatFrom("hr@acme.com", null)).toBe("hr@acme.com");
  });
});

describe("notificationEmail", () => {
  it("escapes HTML and links to the app page", () => {
    const m = notificationEmail({
      to: "a@b.test",
      title: "Asha <script> requested leave",
      body: `2 days · "family" & more`,
      link: "/leave?tab=Approvals",
      organizationName: "Acme",
      origin: "https://hr.acme.com",
    });
    expect(m.subject).toBe("Asha <script> requested leave"); // subject is plain text, not HTML
    expect(m.html).toContain("Asha &lt;script&gt; requested leave");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("2 days · &quot;family&quot; &amp; more");
    expect(m.html).toContain('href="https://hr.acme.com/leave?tab=Approvals"');
    expect(m.text).toBe(`Acme · PeopleHub\n\nAsha <script> requested leave\n2 days · "family" & more\nOpen: https://hr.acme.com/leave?tab=Approvals`);
  });

  it("has no button without a known origin", () => {
    const m = notificationEmail({ to: "a@b.test", title: "T", link: "/leave", origin: null });
    expect(m.html).not.toContain("<a ");
    expect(m.text).not.toContain("Open:");
  });
});

describe("appOrigin", () => {
  it("prefers APP_URL, then the Vercel production domain, then localhost outside production", () => {
    expect(appOrigin({ APP_URL: "https://hr.acme.com/x", VERCEL_PROJECT_PRODUCTION_URL: "p.vercel.app" })).toBe("https://hr.acme.com");
    expect(appOrigin({ VERCEL_PROJECT_PRODUCTION_URL: "peoplehub.vercel.app" })).toBe("https://peoplehub.vercel.app");
    expect(appOrigin({ NODE_ENV: "development", PORT: "3001" })).toBe("http://localhost:3001");
    expect(appOrigin({ NODE_ENV: "production" })).toBeNull();
  });
});

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Uses a throwaway org and cleans up after itself.
describe.skipIf(!process.env.DATABASE_URL)("notificationEmails (T9, against the DB)", () => {
  const ids: Record<string, string> = {};
  const cleanup = async () => {
    await dbUnscoped.employee.deleteMany({ where: { organizationId: ORG } });
    await dbUnscoped.organization.deleteMany({ where: { id: ORG } });
  };

  beforeAll(async () => {
    await cleanup();
    await dbUnscoped.organization.create({ data: { id: ORG, slug: ORG, name: "Acme Email Co", empPrefix: "AEC" } });
    const mk = async (code: string, extra: object) =>
      (ids[code] = (await db.employee.create({ data: { empCode: code, firstName: code, lastName: "T", email: `${code.toLowerCase()}@t.test`, joinDate: new Date(), ...extra } })).id);
    await mk("JOINED", { clerkUserId: "user_email_joined" });
    await mk("DIRONLY", {});
    await mk("GONE", { clerkUserId: "user_email_gone", status: "INACTIVE" });
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("emails only active employees who have joined, branded with the org name", async () => {
    const messages = await notificationEmails(Object.values(ids), { type: "LEAVE_APPROVED", title: "Your Casual Leave was approved", link: "/leave" });
    expect(messages.map((m) => m.to)).toEqual(["joined@t.test"]);
    expect(messages[0].subject).toBe("Your Casual Leave was approved");
    expect(messages[0].text).toContain("Acme Email Co · PeopleHub");
  });
});
