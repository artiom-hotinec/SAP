'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useSignOutAllMutation } from '@/entities/session';
import { ROUTES } from '@/shared/config';

export function useSignOutAll() {
  const router = useRouter();
  const queryClient = useQueryClient();

  return useSignOutAllMutation({
    onSuccess: () => {
      queryClient.clear();
      router.replace(ROUTES.signIn);
    },
  });
}
