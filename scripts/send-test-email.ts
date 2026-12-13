/**
 * Sends one sample notification email with the EMAIL_* / SMTP_* / RESEND_* settings in .env,
 * to check the provider works before relying on it:
 *
 *   npm run email:test -- you@example.com
 */
import "dotenv/config";
import { appOrigin, emailConfig, sendEmail } from "../src/lib/email";
import { notificationEmail } from "../src/lib/email/templates";

async function main() {
  const to = process.argv[2];
  if (!to) throw new Error("Usage: npm run email:test -- you@example.com");
  const config = emailConfig();
  if (!config) throw new Error("Email is off: set EMAIL_PROVIDER (smtp or resend) and its settings in .env");

  const ok = await sendEmail(
    notificationEmail({
      to,
      title: "Test email from PeopleHub",
      body: `If you can read this, ${config.provider} delivery works. Sent from ${config.from}.`,
      link: "/",
      origin: appOrigin(),
    }),
  );
  if (!ok) throw new Error("Sending failed; see the error above");
  console.log(`Sent via ${config.provider} to ${to}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
