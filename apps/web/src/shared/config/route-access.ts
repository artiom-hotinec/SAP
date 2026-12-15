import type { GetSessionInfoDtoRole } from '@/shared/api';
import { ROUTES } from './routes';

type Role = GetSessionInfoDtoRole;

const STAFF: readonly Role[] = ['PROVIDER', 'PORTAL_ADMIN', 'SUPER_ADMIN'];

/**
 * Roles that may open each section, mirroring the API's access matrix
 * (`apps/api/CLAUDE.md`). A route that is not listed is open to every
 * signed-in user. This only hides UI; the API enforces the roles.
 */
const ROUTE_ROLES: readonly { href: string; roles: readonly Role[] }[] = [
  { href: ROUTES.dashboard, roles: STAFF },
  { href: ROUTES.patients, roles: ['PROVIDER', 'PORTAL_ADMIN'] },
  { href: ROUTES.facilities, roles: ['SUPER_ADMIN'] },
  { href: ROUTES.providers, roles: STAFF },
  { href: ROUTES.devices, roles: STAFF },
];

function matches(pathname: string, href: string) {
  if (href === ROUTES.dashboard) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** `role` is `undefined` while the session loads: only unrestricted routes pass. */
export function canAccessRoute(role: Role | undefined, pathname: string) {
  const rule = ROUTE_ROLES.find(({ href }) => matches(pathname, href));
  if (!rule) return true;
  return role !== undefined && rule.roles.includes(role);
}
