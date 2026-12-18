/** One bucket per signed-in user; no session = the client address. */
export function userTracker(req: Record<string, any>): string {
  const id: unknown = (req.session as { id?: unknown } | undefined)?.id;
  if (typeof id === 'string' && id !== '') {
    return `user:${id}`;
  }
  return `ip:${req.ip ?? 'unknown'}`;
}
