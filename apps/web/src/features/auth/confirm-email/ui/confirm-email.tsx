'use client';

import type { ReactNode } from 'react';
import { ROUTES } from '@/shared/config';
import { UiLink } from '@/shared/ui/ui-link';
import { useConfirmEmail } from '../model/use-confirm-email';
import { ResendConfirmationForm } from './resend-confirmation-form';

export interface ConfirmEmailProps {
  /** The `token` query parameter of the link in the mail. */
  token?: string;
}

function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <h1 className="text-h2 leading-9.5 text-grey-800">{title}</h1>
      {children}
    </>
  );
}

export function ConfirmEmail({ token }: ConfirmEmailProps) {
  const status = useConfirmEmail(token);

  switch (status) {
    case 'pending':
      return (
        <div role="status" className="flex flex-col gap-6">
          <Message title="Confirming your email…" />
        </div>
      );
    case 'success':
      return (
        <div role="status" className="flex flex-col gap-6">
          <Message title="Email confirmed">
            <p className="text-body-lg text-grey-800">
              Your email address is confirmed. You can sign in now.
            </p>
            <UiLink href={ROUTES.signIn} size="lg">
              Go to sign in
            </UiLink>
          </Message>
        </div>
      );
    case 'error':
      return (
        <div role="alert" className="flex flex-col gap-6">
          <Message title="Something went wrong">
            <p className="text-body-lg text-grey-800">
              We could not confirm your email. Please try the link again in a
              moment.
            </p>
          </Message>
        </div>
      );
    default:
      // `missing-token` and `invalid-token`: the link cannot work, offer a new one.
      return (
        <div className="flex flex-col gap-6">
          <Message title="This link is not valid">
            <p className="text-body-lg text-grey-800">
              The confirmation link is invalid, expired or already used. Enter
              your email and we will send you a new one.
            </p>
            <ResendConfirmationForm />
            <UiLink href={ROUTES.signIn}>Back to sign in</UiLink>
          </Message>
        </div>
      );
  }
}
