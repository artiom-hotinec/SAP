'use client';

import { useEffect, useState } from 'react';

/**
 * Keeps the token from the link in memory and removes it from the address bar
 * (history, bookmarks, shared screenshots). A reload then shows "not valid".
 */
export function useLinkToken(token: string | undefined) {
  const [kept] = useState(token);

  useEffect(() => {
    if (window.location.search) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname,
      );
    }
  }, []);

  return kept;
}
