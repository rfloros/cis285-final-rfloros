import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client'

// Demo data for the CIS 285 final. Idempotent: every row has a fixed id and a
// group is only created when it does not exist yet, so re-running is a no-op
// (and never overwrites changes made through the app).
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('dotenv').config()
} catch {}

type DemoGroup = {
  id: string
  name: string
  information: string
  closed: boolean
  people: { id: string; name: string }[]
  expenses: {
    id: string
    title: string
    amount: number // minor units (cents)
    paidById: string
    day: number // day of the current month
  }[]
}

const demoGroups: DemoGroup[] = [
  {
    id: 'demo-roommates',
    name: 'Demo Roommates',
    information: 'Demo data created by npm run seed:demo',
    closed: false,
    people: [
      { id: 'demo-alice', name: 'Alice' },
      { id: 'demo-bob', name: 'Bob' },
      { id: 'demo-carol', name: 'Carol' },
    ],
    expenses: [
      {
        id: 'demo-exp-rent',
        title: 'Rent',
        amount: 120000,
        paidById: 'demo-alice',
        day: 1,
      },
      {
        id: 'demo-exp-groceries',
        title: 'Groceries',
        amount: 8450,
        paidById: 'demo-bob',
        day: 3,
      },
      {
        id: 'demo-exp-internet',
        title: 'Internet',
        amount: 6000,
        paidById: 'demo-carol',
        day: 5,
      },
    ],
  },
  {
    // F1 "Close group": starts closed so the Closed banner shows right away.
    id: 'final-demo',
    name: 'Final Demo (closed)',
    information: 'Closed group for the F1 demo. Reopen it to edit expenses.',
    closed: true,
    people: [
      { id: 'final-dana', name: 'Dana' },
      { id: 'final-eli', name: 'Eli' },
      { id: 'final-fay', name: 'Fay' },
    ],
    expenses: [
      {
        id: 'final-exp-hotel',
        title: 'Hotel',
        amount: 45000,
        paidById: 'final-dana',
        day: 2,
      },
      {
        id: 'final-exp-dinner',
        title: 'Dinner',
        amount: 9600,
        paidById: 'final-eli',
        day: 3,
      },
      {
        id: 'final-exp-taxi',
        title: 'Taxi',
        amount: 3200,
        paidById: 'final-fay',
        day: 4,
      },
      {
        id: 'final-exp-museum',
        title: 'Museum tickets',
        amount: 5400,
        paidById: 'final-dana',
        day: 5,
      },
    ],
  },
]

async function seedGroup(prisma: PrismaClient, g: DemoGroup) {
  if (await prisma.group.findUnique({ where: { id: g.id } })) {
    console.log(`seed:demo - group "${g.id}" already exists, skipping.`)
    return
  }
  const now = new Date()
  await prisma.group.create({
    data: {
      id: g.id,
      name: g.name,
      information: g.information,
      currency: '$',
      currencyCode: 'USD',
      closedAt: g.closed ? now : null,
      participants: { create: g.people },
      expenses: {
        create: g.expenses.map((e) => ({
          id: e.id,
          title: e.title,
          amount: e.amount,
          paidById: e.paidById,
          expenseDate: new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), e.day),
          ),
          splitMode: 'EVENLY' as const,
          paidFor: {
            create: g.people.map((p) => ({ participantId: p.id, shares: 100 })),
          },
        })),
      },
      ...(g.closed && {
        activities: {
          create: [
            {
              id: `${g.id}-activity-close`,
              activityType: 'CLOSE_GROUP' as const,
              participantId: g.people[0].id,
            },
          ],
        },
      }),
    },
  })
  console.log(`seed:demo - created group "${g.id}".`)
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.POSTGRES_PRISMA_URL,
    }),
  })
  try {
    // One group failing (e.g. a concurrent run created it first) must not
    // stop the others.
    for (const group of demoGroups) {
      try {
        await seedGroup(prisma, group)
      } catch (err) {
        console.error(`seed:demo - group "${group.id}" failed (ignored):`, err)
      }
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  // Never fail the Codespace setup because of demo data.
  console.error('seed:demo failed (ignored):', err)
})
