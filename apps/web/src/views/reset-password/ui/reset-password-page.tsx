import { ResetPasswordForm } from '@/features/auth/reset-password';
import { UiLogo } from '@/shared/ui/ui-logo';

export interface ResetPasswordPageProps {
  token?: string;
}

export function ResetPasswordPage({ token }: ResetPasswordPageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6">
      <div className="flex w-81.75 flex-col gap-10">
        <UiLogo size="lg" />
        <ResetPasswordForm token={token} />
      </div>
    </main>
  );
}
