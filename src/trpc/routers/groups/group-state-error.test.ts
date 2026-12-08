import { TRPCError } from '@trpc/server'
import { GroupClosedError } from '../../../lib/api'
import { isGroupClosedError } from '../../../lib/group-closed-error'
import { toTRPCGroupStateError } from './group-state-error'

jest.mock('../../../lib/api', () => ({
  GroupClosedError: class GroupClosedError extends Error {
    constructor() {
      super('This group is closed.')
    }
  },
}))

describe('toTRPCGroupStateError', () => {
  it('maps GroupClosedError to FORBIDDEN with the closed message', () => {
    const error = toTRPCGroupStateError(new GroupClosedError())
    expect(error).toBeInstanceOf(TRPCError)
    expect((error as TRPCError).code).toBe('FORBIDDEN')
    expect((error as TRPCError).message).toBe('This group is closed.')
  })

  it('maps unknown groups to NOT_FOUND and state conflicts to CONFLICT', () => {
    expect(
      (toTRPCGroupStateError(new Error('Invalid group ID')) as TRPCError).code,
    ).toBe('NOT_FOUND')
    expect(
      (toTRPCGroupStateError(new Error('Group is already closed')) as TRPCError)
        .code,
    ).toBe('CONFLICT')
    expect(
      (toTRPCGroupStateError(new Error('Group is not closed')) as TRPCError)
        .code,
    ).toBe('CONFLICT')
  })

  it('leaves unrelated errors untouched', () => {
    const other = new Error('boom')
    expect(toTRPCGroupStateError(other)).toBe(other)
  })
})

describe('isGroupClosedError', () => {
  it('is true only for FORBIDDEN tRPC errors', () => {
    expect(isGroupClosedError({ data: { code: 'FORBIDDEN' } })).toBe(true)
    expect(isGroupClosedError({ data: { code: 'NOT_FOUND' } })).toBe(false)
    expect(isGroupClosedError(new Error('x'))).toBe(false)
    expect(isGroupClosedError(null)).toBe(false)
  })
})
