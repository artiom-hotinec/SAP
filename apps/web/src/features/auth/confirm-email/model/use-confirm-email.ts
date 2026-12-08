'use client';

import { useEffect, useRef } from 'react';
import { useConfirmEmailMutation } from '@/entities/session';

export type ConfirmEmailStatus =
  'missing-token' | 'pending' | 'success' | 'invalid-token' | 'error';

/**
 * Confirms the email with the token from the link, once per token. The token
 * is single-use, so a second request (React Strict Mode runs effects twice in
 * development) would turn a success into "invalid link".
 */
export function useConfirmEmail(token: string | undefined): ConfirmEmailStatus {
  const { mutate, isSuccess, error } = useConfirmEmailMutation();
  const sentToken = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!token || sentToken.current === token) {
      return;
    }

    sentToken.current = token;
    mutate({ token });
  }, [token, mutate]);

  if (!token) return 'missing-token';
  if (isSuccess) return 'success';
  if (error) {
    // The API answers 400 for an unknown, expired or already used token.
    return error.response?.status === 400 ? 'invalid-token' : 'error';
  }

  return 'pending';
}
