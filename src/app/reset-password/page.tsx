import { AuthShell } from "@/app/auth-shell";
import { ResetPasswordForm } from "@/app/auth-forms";

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return (
    <AuthShell>
      <ResetPasswordForm token={typeof token === "string" ? token : null} />
    </AuthShell>
  );
}
