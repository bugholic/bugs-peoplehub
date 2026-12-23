import { AuthShell } from "@/app/auth-shell";
import { ForgotPasswordForm } from "@/app/auth-forms";

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
