'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useUserQuery, userQueryKey } from '@/entities/user';
import { UiButton } from '@/shared/ui/ui-button';
import { ConfirmTwoFactorDrawer } from './confirm-two-factor-drawer';
import type { ConfirmMode } from './confirm-two-factor-drawer';
import { EnableTwoFactorDrawer } from './enable-two-factor-drawer';

type Open = 'enable' | ConfirmMode | null;

const cardClasses =
  'flex min-h-18 items-center justify-between gap-6 rounded-lg border border-grey-500 bg-white py-3 pr-6 pl-6';

export function TwoFactorCard() {
  const { data, isPending, isError } = useUserQuery();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Open>(null);

  if (isPending) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading two-factor authentication"
        className="h-18 animate-pulse rounded-lg border border-grey-500 bg-grey-200"
      />
    );
  }
  if (isError) {
    return (
      <p role="alert" className="text-body-md text-grey-700">
        Failed to load two-factor authentication.
      </p>
    );
  }

  const close = () => setOpen(null);
  const done = () => {
    close();
    void queryClient.invalidateQueries({ queryKey: userQueryKey });
  };

  return (
    <section aria-label="Two-factor authentication" className={cardClasses}>
      <div>
        <p className="text-body-md font-bold text-grey-800">
          Two-factor authentication
        </p>
        <p className="text-body-md font-light text-grey-700">
          {data.twoFactorEnabled
            ? `Enabled. ${data.recoveryCodesLeft} recovery ${data.recoveryCodesLeft === 1 ? 'code' : 'codes'} left.`
            : 'Ask for a code from your authenticator app when you sign in.'}
        </p>
      </div>
      <div className="flex items-center gap-6">
        {data.twoFactorEnabled ? (
          <>
            <UiButton
              type="button"
              variant="link"
              aria-haspopup="dialog"
              onClick={() => setOpen('regenerate')}
            >
              Regenerate recovery codes
            </UiButton>
            <UiButton
              type="button"
              variant="cancel"
              aria-haspopup="dialog"
              onClick={() => setOpen('disable')}
            >
              Disable
            </UiButton>
          </>
        ) : (
          <UiButton
            type="button"
            variant="link"
            aria-haspopup="dialog"
            onClick={() => setOpen('enable')}
          >
            Enable
          </UiButton>
        )}
      </div>
      {open === 'enable' && (
        <EnableTwoFactorDrawer open onClose={close} onDone={done} />
      )}
      {(open === 'disable' || open === 'regenerate') && (
        <ConfirmTwoFactorDrawer
          open
          mode={open}
          onClose={close}
          onDone={done}
        />
      )}
    </section>
  );
}
