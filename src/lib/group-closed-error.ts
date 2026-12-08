/**
 * Whether an error thrown by a tRPC mutation is the server rejecting a change
 * because the group is closed (`FORBIDDEN`, see `GroupClosedError` in api.ts).
 */
export function isGroupClosedError(error: unknown): boolean {
  const data = (error as { data?: { code?: string } } | null)?.data
  return data?.code === 'FORBIDDEN'
}
