import { GroupClosedError } from '@/lib/api'
import { TRPCError } from '@trpc/server'

/**
 * Maps the errors thrown by the close/reopen logic and by the expense guard
 * to tRPC errors, so the client gets a meaningful code instead of a 500.
 */
export function toTRPCGroupStateError(error: unknown): unknown {
  if (error instanceof GroupClosedError) {
    return new TRPCError({ code: 'FORBIDDEN', message: error.message })
  }
  if (error instanceof Error) {
    if (error.message === 'Invalid group ID')
      return new TRPCError({ code: 'NOT_FOUND', message: error.message })
    if (
      error.message === 'Group is already closed' ||
      error.message === 'Group is not closed'
    )
      return new TRPCError({ code: 'CONFLICT', message: error.message })
  }
  return error
}
