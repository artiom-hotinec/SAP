/** Same email in any spelling = same bucket; no usable email = the client address. */
export function accountTracker(req: Record<string, any>): string {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  if (typeof email === 'string' && email.trim() !== '') {
    return `email:${email.trim().toLowerCase()}`;
  }
  return `ip:${req.ip ?? 'unknown'}`;
}
