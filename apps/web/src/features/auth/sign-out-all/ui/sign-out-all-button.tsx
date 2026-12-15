'use client';

import { UiButton } from '@/shared/ui/ui-button';
import { useSignOutAll } from '../model/use-sign-out-all';

export function SignOutAllButton({ className }: { className?: string }) {
  const { mutate, isPending, isError } = useSignOutAll();

  return (
    <div className="flex items-center gap-4">
      {isError ? (
        <p role="alert" className="text-body-md text-red-brand">
          Could not sign out. Try again.
        </p>
      ) : null}
      <UiButton
        type="button"
        variant="cancel"
        className={className}
        disabled={isPending}
        onClick={() => mutate()}
      >
        Sign out everywhere
      </UiButton>
    </div>
  );
}
