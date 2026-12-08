import { ConfirmEmail } from '@/features/auth/confirm-email';
import { UiLogo } from '@/shared/ui/ui-logo';

export interface ConfirmEmailPageProps {
  token?: string;
}

export function ConfirmEmailPage({ token }: ConfirmEmailPageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-white px-6">
      <div className="flex w-81.75 flex-col gap-10">
        <UiLogo size="lg" />
        <ConfirmEmail token={token} />
      </div>
    </main>
  );
}
