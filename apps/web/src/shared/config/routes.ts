export const ROUTES = {
  dashboard: '/',
  patients: '/patients',
  facilities: '/facilities',
  providers: '/providers',
  devices: '/devices',
  settings: '/settings',
  signIn: '/sign-in',
  confirmEmail: '/confirm-email',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  uiKit: '/ui-kit',
} as const;

/** Path of a single provider's details page. */
export const providerDetailsRoute = (id: string) =>
  `${ROUTES.providers}/${encodeURIComponent(id)}`;

/** Path of a single patient's details page. */
export const patientDetailsRoute = (id: string) =>
  `${ROUTES.patients}/${encodeURIComponent(id)}`;

export type AppRoute = (typeof ROUTES)[keyof typeof ROUTES];
