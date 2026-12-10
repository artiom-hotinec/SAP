interface ThrottleError {
  response?: {
    status?: number;
    headers?: unknown;
  };
}

function readRetryAfter(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined;

  // Axios lowercases header names; AxiosHeaders also has a case-insensitive `get`.
  const value =
    'get' in headers && typeof headers.get === 'function'
      ? (headers.get as (name: string) => unknown).call(headers, 'retry-after')
      : (headers as Record<string, unknown>)['retry-after'];
  const seconds = Number(value);

  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

function formatWait(seconds: number | undefined): string {
  if (seconds === undefined) return 'a minute';
  if (seconds < 60) {
    const rounded = Math.ceil(seconds);
    return rounded === 1 ? '1 second' : `${rounded} seconds`;
  }
  const minutes = Math.ceil(seconds / 60);

  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
}

/**
 * The message for a 429 from the API (rate limit), or `undefined` for any other error.
 * Uses the `Retry-After` header (seconds) for the wait when the API sent one.
 */
export function getThrottleMessage(error: unknown): string | undefined {
  const response = (error as ThrottleError | null | undefined)?.response;
  if (response?.status !== 429) return undefined;

  return `Too many attempts. Try again in ${formatWait(readRetryAfter(response.headers))}.`;
}
