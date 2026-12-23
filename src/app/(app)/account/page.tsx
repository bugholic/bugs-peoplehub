import { PageHeader } from "@/components/ui";
import { googleSignInEnabled } from "@/lib/auth";
import { requirePageSession } from "@/lib/authz";
import { dbUnscoped } from "@/lib/db";
import { AccountSettings } from "./account-settings";

export default async function AccountPage() {
  const session = await requirePageSession();
  const accounts = await dbUnscoped.account.findMany({ where: { userId: session.userId }, select: { providerId: true } });
  return (
    <>
      <PageHeader title="Account" description="Your password, Google sign-in and other devices." />
      <AccountSettings
        hasPassword={accounts.some((a) => a.providerId === "credential")}
        hasGoogle={accounts.some((a) => a.providerId === "google")}
        google={googleSignInEnabled()}
      />
    </>
  );
}
