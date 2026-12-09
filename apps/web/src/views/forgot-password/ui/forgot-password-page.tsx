import { ForgotPasswordForm } from '@/features/auth/forgot-password';
import { UiLogo } from '@/shared/ui/ui-logo';

export function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6">
      <div className="flex w-81.75 flex-col gap-10">
        <UiLogo size="lg" />
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
