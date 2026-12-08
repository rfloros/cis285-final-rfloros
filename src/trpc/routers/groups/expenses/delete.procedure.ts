import { deleteExpense } from '@/lib/api'
import { baseProcedure } from '@/trpc/init'
import { toTRPCGroupStateError } from '@/trpc/routers/groups/group-state-error'
import { z } from 'zod'

export const deleteGroupExpenseProcedure = baseProcedure
  .input(
    z.object({
      expenseId: z.string().min(1),
      groupId: z.string().min(1),
      participantId: z.string().optional(),
    }),
  )
  .mutation(async ({ input: { expenseId, groupId, participantId } }) => {
    try {
      await deleteExpense(groupId, expenseId, participantId)
    } catch (error) {
      throw toTRPCGroupStateError(error)
    }
    return {}
  })
