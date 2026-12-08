import { reopenGroup } from '@/lib/api'
import { baseProcedure } from '@/trpc/init'
import { toTRPCGroupStateError } from '@/trpc/routers/groups/group-state-error'
import { z } from 'zod'

export const reopenGroupProcedure = baseProcedure
  .input(
    z.object({
      groupId: z.string().min(1),
      participantId: z.string().optional(),
    }),
  )
  .mutation(async ({ input: { groupId, participantId } }) => {
    try {
      await reopenGroup(groupId, participantId)
    } catch (error) {
      throw toTRPCGroupStateError(error)
    }
  })
