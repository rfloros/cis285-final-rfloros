import {
  assertGroupOpen,
  closeGroup,
  createExpense,
  deleteExpense,
  getGroup,
  getGroupExpenses,
  GroupClosedError,
  reopenGroup,
  updateExpense,
} from './api'
import { prisma } from './prisma'
import { ExpenseFormValues } from './schemas'

jest.mock('./prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    activity: { create: jest.fn() },
    expense: {
      create: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    group: { findUnique: jest.fn(), updateMany: jest.fn() },
    recurringExpenseLink: { findMany: jest.fn() },
  },
}))

let mockIdCount = 0
jest.mock('./random', () => ({
  randomId: () => `random-id-${++mockIdCount}`,
}))

describe('getGroupExpenses', () => {
  it('copies the documents of a recurring expense to the next occurrence instead of moving them', async () => {
    const document = {
      id: 'document-1',
      url: 'https://example.com/receipt.jpg',
      width: 800,
      height: 600,
      expenseId: 'expense-1',
    }
    const currentFrameExpense = {
      id: 'expense-1',
      groupId: 'group-1',
      title: 'Rent',
      amount: 1000,
      categoryId: 0,
      paidById: 'participant-1',
      recurrenceRule: 'DAILY',
      createdAt: new Date(),
      category: null,
      paidBy: { id: 'participant-1' },
      paidFor: [
        { expenseId: 'expense-1', participantId: 'participant-1', shares: 1 },
      ],
      documents: [document],
    }

    const createExpense = jest.fn(async ({ data }) => ({
      ...currentFrameExpense,
      id: data.id,
      createdAt: new Date(),
    }))
    const transaction = {
      expense: { create: createExpense },
      recurringExpenseLink: { update: jest.fn() },
    }

    jest.mocked(prisma.recurringExpenseLink.findMany).mockResolvedValue([
      {
        id: 'link-1',
        groupId: 'group-1',
        currentFrameExpenseId: 'expense-1',
        // An hour ago, so exactly one daily occurrence is due.
        nextExpenseDate: new Date(Date.now() - 60 * 60 * 1000),
        nextExpenseCreatedAt: null,
        currentFrameExpense,
      },
    ] as never)
    jest
      .mocked(prisma.$transaction)
      .mockImplementation((async (callback: (tx: unknown) => unknown) =>
        callback(transaction)) as never)
    jest.mocked(prisma.expense.findMany).mockResolvedValue([])

    await getGroupExpenses('group-1')

    expect(createExpense).toHaveBeenCalledTimes(1)
    const { documents } = createExpense.mock.calls[0][0].data
    expect(documents).toEqual({
      createMany: {
        data: [
          {
            id: expect.any(String),
            url: document.url,
            width: document.width,
            height: document.height,
          },
        ],
      },
    })
    // Reusing the id would point the existing document at the new expense
    // and take it away from the expense it was uploaded for.
    expect(documents.createMany.data[0].id).not.toBe(document.id)
  })
})

describe('createRecurringExpenses', () => {
  const day = (date: Date) => date.toISOString().slice(0, 10)

  function setUp({
    recurrenceRule,
    expenseDate,
    nextExpenseDate,
    anchorDay,
  }: {
    recurrenceRule: string | null
    expenseDate: Date
    nextExpenseDate: Date
    anchorDay: number | null
  }) {
    const currentFrameExpense = {
      id: 'expense-1',
      groupId: 'group-1',
      title: 'Rent',
      amount: 1000,
      categoryId: 0,
      paidById: 'participant-1',
      recurrenceRule,
      expenseDate,
      createdAt: new Date(),
      category: null,
      paidBy: { id: 'participant-1' },
      paidFor: [],
      documents: [],
    }
    const createExpense = jest.fn(async ({ data }) => ({
      ...currentFrameExpense,
      id: data.id,
      expenseDate: data.expenseDate,
      createdAt: new Date(),
    }))
    const updateLink = jest.fn()
    const transaction = {
      expense: { create: createExpense },
      recurringExpenseLink: { update: updateLink },
    }
    jest.mocked(prisma.recurringExpenseLink.findMany).mockResolvedValue([
      {
        id: 'link-1',
        groupId: 'group-1',
        currentFrameExpenseId: 'expense-1',
        nextExpenseDate,
        nextExpenseCreatedAt: null,
        anchorDay,
        currentFrameExpense,
      },
    ] as never)
    jest
      .mocked(prisma.$transaction)
      .mockImplementation((async (callback: (tx: unknown) => unknown) =>
        callback(transaction)) as never)
    jest.mocked(prisma.expense.findMany).mockResolvedValue([])
    return { createExpense, updateLink }
  }

  beforeEach(() => jest.clearAllMocks())

  it.each([null, 'NONE'])(
    'creates nothing and returns when the rule is %p',
    async (recurrenceRule) => {
      const { createExpense } = setUp({
        recurrenceRule,
        expenseDate: new Date(Date.UTC(2025, 0, 31)),
        nextExpenseDate: new Date(Date.UTC(2025, 1, 28)),
        anchorDay: null,
      })

      await getGroupExpenses('group-1')

      expect(createExpense).not.toHaveBeenCalled()
    },
  )

  it('keeps the stored anchor day across a short month', async () => {
    const { createExpense } = setUp({
      recurrenceRule: 'MONTHLY',
      expenseDate: new Date(Date.UTC(2025, 0, 31)),
      nextExpenseDate: new Date(Date.UTC(2025, 1, 28)),
      anchorDay: 31,
    })

    await getGroupExpenses('group-1')

    const created = createExpense.mock.calls.map(([{ data }]) => data)
    expect(day(created[0].expenseDate)).toBe('2025-02-28')
    expect(day(created[1].expenseDate)).toBe('2025-03-31')
    expect(created[0].recurringExpenseLink.create.anchorDay).toBe(31)
  })

  it('derives the anchor day of a link created before the column existed', async () => {
    const { createExpense, updateLink } = setUp({
      recurrenceRule: 'MONTHLY',
      expenseDate: new Date(Date.UTC(2025, 0, 31)),
      nextExpenseDate: new Date(Date.UTC(2025, 1, 28)),
      anchorDay: null,
    })

    await getGroupExpenses('group-1')

    const created = createExpense.mock.calls.map(([{ data }]) => data)
    expect(day(created[1].expenseDate)).toBe('2025-03-31')
    expect(created[0].recurringExpenseLink.create.anchorDay).toBe(31)
    expect(updateLink.mock.calls[0][0].data.anchorDay).toBe(31)
  })

  it('repeats a yearly expense on 29 February in common years', async () => {
    const { createExpense } = setUp({
      recurrenceRule: 'YEARLY',
      expenseDate: new Date(Date.UTC(2024, 1, 29)),
      nextExpenseDate: new Date(Date.UTC(2025, 1, 28)),
      anchorDay: null,
    })

    await getGroupExpenses('group-1')

    const created = createExpense.mock.calls.map(([{ data }]) => data)
    expect(day(created[0].expenseDate)).toBe('2025-02-28')
    expect(day(created[1].expenseDate)).toBe('2026-02-28')
    expect(created[0].recurringExpenseLink.create.anchorDay).toBe(29)
  })
})

describe('updateExpense', () => {
  const existingExpense = {
    id: 'expense-1',
    groupId: 'group-1',
    title: 'Rent',
    expenseDate: new Date(Date.UTC(2025, 0, 15)),
    recurrenceRule: 'MONTHLY',
    paidFor: [{ expenseId: 'expense-1', participantId: 'participant-1' }],
    documents: [],
    recurringExpenseLink: {
      id: 'link-1',
      nextExpenseCreatedAt: null,
      nextExpenseDate: new Date(Date.UTC(2025, 1, 15)),
      anchorDay: 15,
    },
  }

  const formValues = (
    overrides: Partial<ExpenseFormValues>,
  ): ExpenseFormValues =>
    ({
      expenseDate: existingExpense.expenseDate,
      title: 'Rent',
      category: 0,
      amount: 1000,
      paidBy: 'participant-1',
      paidFor: [{ participant: 'participant-1', shares: 1 }],
      splitMode: 'EVENLY',
      isReimbursement: false,
      documents: [],
      recurrenceRule: 'MONTHLY',
      ...overrides,
    }) as ExpenseFormValues

  async function linkUpdate(values: ExpenseFormValues) {
    jest.mocked(prisma.group.findUnique).mockResolvedValue({
      id: 'group-1',
      participants: [{ id: 'participant-1' }],
    } as never)
    jest
      .mocked(prisma.expense.findUnique)
      .mockResolvedValue(existingExpense as never)
    await updateExpense('group-1', 'expense-1', values)
    return jest.mocked(prisma.expense.update).mock.calls[0][0].data
      .recurringExpenseLink
  }

  beforeEach(() => jest.clearAllMocks())

  it('reschedules the next occurrence from the new expense date', async () => {
    const link = await linkUpdate(
      formValues({ expenseDate: new Date(Date.UTC(2025, 0, 31)) }),
    )

    expect(link).toEqual({
      update: {
        nextExpenseDate: new Date(Date.UTC(2025, 1, 28)),
        anchorDay: 31,
      },
      delete: false,
    })
  })

  it('leaves the link alone when neither the date nor the rule changes', async () => {
    const link = await linkUpdate(formValues({ title: 'New rent' }))

    expect(link).toEqual({ delete: false })
  })

  it('only deletes the link when the rule is switched to NONE', async () => {
    const link = await linkUpdate(
      formValues({
        recurrenceRule: 'NONE',
        expenseDate: new Date(Date.UTC(2025, 0, 31)),
      }),
    )

    expect(link).toEqual({ delete: true })
  })

  it('schedules the next occurrence a year later when switching to yearly', async () => {
    const link = await linkUpdate(formValues({ recurrenceRule: 'YEARLY' }))

    expect(link?.update).toEqual({
      nextExpenseDate: new Date(Date.UTC(2026, 0, 15)),
      anchorDay: 15,
    })
  })

  it('clears the anchor day when switching to weekly', async () => {
    const link = await linkUpdate(formValues({ recurrenceRule: 'WEEKLY' }))

    expect(link?.update).toEqual({
      nextExpenseDate: new Date(Date.UTC(2025, 0, 22)),
      anchorDay: null,
    })
  })
})

describe('closed groups (F1)', () => {
  const closedAt = new Date(Date.UTC(2026, 11, 1))
  const participants = [{ id: 'participant-1' }]
  const values = {
    expenseDate: new Date(Date.UTC(2026, 11, 2)),
    title: 'Dinner',
    category: 0,
    amount: 1000,
    paidBy: 'participant-1',
    paidFor: [{ participant: 'participant-1', shares: 1 }],
    splitMode: 'EVENLY',
    isReimbursement: false,
    documents: [],
    recurrenceRule: 'NONE',
  } as unknown as ExpenseFormValues

  const mockGroups = (groups: Record<string, { closedAt: Date | null }>) =>
    jest
      .mocked(prisma.group.findUnique)
      .mockImplementation((async ({ where }: { where: { id: string } }) =>
        groups[where.id]
          ? { id: where.id, participants, ...groups[where.id] }
          : null) as never)

  beforeEach(() => {
    jest.resetAllMocks()
    mockGroups({ closed: { closedAt }, open: { closedAt: null } })
  })

  it('assertGroupOpen throws GroupClosedError only when closedAt is set', () => {
    expect(() => assertGroupOpen({ closedAt })).toThrow(GroupClosedError)
    expect(() => assertGroupOpen({ closedAt })).toThrow('This group is closed.')
    expect(() => assertGroupOpen({ closedAt: null })).not.toThrow()
  })

  it('createExpense rejects a closed group and writes nothing', async () => {
    await expect(createExpense(values, 'closed')).rejects.toBeInstanceOf(
      GroupClosedError,
    )
    expect(prisma.expense.create).not.toHaveBeenCalled()
    expect(prisma.activity.create).not.toHaveBeenCalled()
  })

  it('createExpense still works on an open group', async () => {
    jest.mocked(prisma.expense.create).mockResolvedValue({ id: 'e1' } as never)
    await createExpense(values, 'open')
    expect(prisma.expense.create).toHaveBeenCalledTimes(1)
  })

  it('updateExpense rejects an expense of a closed group and writes nothing', async () => {
    jest
      .mocked(prisma.expense.findUnique)
      .mockResolvedValue({ id: 'e1', groupId: 'closed' } as never)
    await expect(updateExpense('closed', 'e1', values)).rejects.toBeInstanceOf(
      GroupClosedError,
    )
    expect(prisma.expense.update).not.toHaveBeenCalled()
    expect(prisma.activity.create).not.toHaveBeenCalled()
  })

  it('deleteExpense rejects an expense of a closed group and deletes nothing', async () => {
    jest
      .mocked(prisma.expense.findUnique)
      .mockResolvedValue({ id: 'e1', groupId: 'closed' } as never)
    await expect(deleteExpense('closed', 'e1')).rejects.toBeInstanceOf(
      GroupClosedError,
    )
    expect(prisma.expense.delete).not.toHaveBeenCalled()
    expect(prisma.activity.create).not.toHaveBeenCalled()
  })

  it("deleteExpense checks the expense's own group, not the groupId it was sent with", async () => {
    // The caller names an open group but the expense belongs to a closed one.
    jest
      .mocked(prisma.expense.findUnique)
      .mockResolvedValue({ id: 'e1', groupId: 'closed' } as never)
    await expect(deleteExpense('open', 'e1')).rejects.toBeInstanceOf(
      GroupClosedError,
    )
    expect(prisma.expense.delete).not.toHaveBeenCalled()
  })

  it('does not create recurring expenses for closed groups', async () => {
    jest.mocked(prisma.recurringExpenseLink.findMany).mockResolvedValue([])
    jest.mocked(prisma.expense.findMany).mockResolvedValue([])
    await getGroupExpenses('open')
    expect(
      jest.mocked(prisma.recurringExpenseLink.findMany).mock.calls[0][0]?.where,
    ).toMatchObject({
      currentFrameExpense: { group: { closedAt: null } },
    })
  })

  it('closeGroup closes an open group and logs CLOSE_GROUP', async () => {
    jest.mocked(prisma.group.updateMany).mockResolvedValue({ count: 1 })
    await closeGroup('open', 'participant-1')
    expect(prisma.group.updateMany).toHaveBeenCalledWith({
      where: { id: 'open', closedAt: null },
      data: { closedAt: expect.any(Date) },
    })
    expect(prisma.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        groupId: 'open',
        activityType: 'CLOSE_GROUP',
        participantId: 'participant-1',
      }),
    })
  })

  it('closeGroup rejects an unknown or already closed group without logging', async () => {
    jest.mocked(prisma.group.updateMany).mockResolvedValue({ count: 0 })
    await expect(closeGroup('closed')).rejects.toThrow('already closed')
    await expect(closeGroup('missing')).rejects.toThrow('Invalid group ID')
    expect(prisma.activity.create).not.toHaveBeenCalled()
  })

  it('reopenGroup reopens a closed group and logs REOPEN_GROUP; an open group is rejected', async () => {
    jest.mocked(prisma.group.updateMany).mockResolvedValueOnce({ count: 1 })
    await reopenGroup('closed')
    expect(prisma.group.updateMany).toHaveBeenCalledWith({
      where: { id: 'closed', closedAt: { not: null } },
      data: { closedAt: null },
    })
    expect(prisma.activity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ activityType: 'REOPEN_GROUP' }),
    })

    jest.mocked(prisma.group.updateMany).mockResolvedValueOnce({ count: 0 })
    await expect(reopenGroup('open')).rejects.toThrow('not closed')
  })

  it('getGroup returns closedAt (read by groups.get / groups.getDetails, the context, the banner and the button)', async () => {
    const group = await getGroup('closed')
    expect(group?.closedAt).toEqual(closedAt)
    expect((await getGroup('open'))?.closedAt).toBeNull()
  })

  it('getGroup loads whole group rows: no `select` that could leave closedAt out', async () => {
    await getGroup('closed')
    const args = jest.mocked(prisma.group.findUnique).mock.calls[0][0]
    expect(args).not.toHaveProperty('select')
    expect(args.include).toEqual({ participants: true })
  })
})
