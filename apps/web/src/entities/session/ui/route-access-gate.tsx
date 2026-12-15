'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { canAccessRoute } from '@/shared/config';
import { UiPageTitle } from '@/shared/ui/ui-page-title';
import { useSessionQuery } from '../api/session-query';

/**
 * Shows a "no access" state instead of a page whose API calls would answer
 * 403 `forbidden-role` for the signed-in role. Children render while the
 * session loads or if it fails (the API and the 401 handling decide then).
 */
export function RouteAccessGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data } = useSessionQuery();

  if (data && !canAccessRoute(data.role, pathname)) {
    return (
      <div className="w-full max-w-266.75">
        <UiPageTitle>No access</UiPageTitle>
        <p role="alert" className="mt-6 text-body-md text-grey-700">
          Your role does not have access to this page.
        </p>
      </div>
    );
  }

  return children;
}
