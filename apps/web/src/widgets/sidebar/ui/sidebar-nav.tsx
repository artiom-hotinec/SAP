'use client';

import { usePathname } from 'next/navigation';
import { useSessionQuery } from '@/entities/session';
import { canAccessRoute } from '@/shared/config';
import { SIDEBAR_NAV_ITEMS } from '../config/nav-items';
import { SidebarNavList } from './sidebar-nav-list';

/** Hides entries the role cannot open (cosmetic; the API enforces roles). */
export function SidebarNav() {
  const { data } = useSessionQuery();
  const items = SIDEBAR_NAV_ITEMS.filter((item) =>
    canAccessRoute(data?.role, item.href),
  );

  return <SidebarNavList pathname={usePathname()} items={items} />;
}
