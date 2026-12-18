import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { queryClient } from './query-client';

export const apiInstance = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

/** Routes where a 401 is a real answer, not an expired access token. */
const NO_REFRESH_URLS = [
  '/auth/login',
  '/auth/2fa/login',
  '/auth/refresh',
  '/auth/logout',
];
const SIGN_IN_PATH = '/sign-in';
/** Pages that work without a session; a failed refresh must not bounce them. */
const SIGNED_OUT_PATHS = [
  SIGN_IN_PATH,
  '/forgot-password',
  '/confirm-email',
  '/reset-password',
  '/ui-kit',
];

type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean };

let refreshing: Promise<void> | null = null;

/** One shared refresh for all parallel 401s; the API rotates the refresh token, so a second call would look like a replay. */
function refreshSession(): Promise<void> {
  refreshing ??= apiInstance
    .post('/auth/refresh')
    .then(() => undefined)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function goToSignIn() {
  queryClient.clear();
  if (
    typeof window !== 'undefined' &&
    !SIGNED_OUT_PATHS.includes(window.location.pathname)
  ) {
    window.location.assign(SIGN_IN_PATH);
  }
}

apiInstance.interceptors.response.use(undefined, async (error: unknown) => {
  if (!axios.isAxiosError(error) || error.response?.status !== 401) {
    throw error;
  }
  const config = error.config as RetriableConfig | undefined;
  if (
    !config ||
    config._retried ||
    (config.url && NO_REFRESH_URLS.includes(config.url))
  ) {
    throw error;
  }

  try {
    await refreshSession();
  } catch {
    goToSignIn();
    throw error;
  }
  config._retried = true;
  return apiInstance(config);
});

export const createInstance = <T>(
  config: AxiosRequestConfig,
  options?: AxiosRequestConfig,
): Promise<T> => {
  // needs for orval
  return apiInstance({
    ...config,
    ...options,
  }).then((r) => r.data);
};

export type BodyType<Data> = Data;

export type ErrorType<Error> = AxiosError<Error>;
