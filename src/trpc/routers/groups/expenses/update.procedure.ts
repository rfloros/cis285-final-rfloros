import { updateExpense } from '@/lib/api'
import { expenseFormSchema } from '@/lib/schemas'
import { baseProcedure } from '@/trpc/init'
import { toTRPCGroupStateError } from '@/trpc/routers/groups/group-state-error'
import { z } from 'zod'

export const updateGroupExpenseProcedure = baseProcedure
  .input(
    z.object({
      expenseId: z.string().min(1),
      groupId: z.string().min(1),
      expenseFormValues: expenseFormSchema,
      participantId: z.string().optional(),
    }),
  )
  .mutation(
    async ({
      input: { expenseId, groupId, expenseFormValues, participantId },
    }) => {
      try {
        const expense = await updateExpense(
          groupId,
          expenseId,
          expenseFormValues,
          participantId,
        )
        return { expenseId: expense.id }
      } catch (error) {
        throw toTRPCGroupStateError(error)
      }
    },
  )
