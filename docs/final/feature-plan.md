# Feature Plan — F1 "Close group"

Closing a group freezes its expenses. A **Close / Reopen** button toggles the state. While the group is closed, the server rejects any attempt to create, edit or delete an expense, and every group page shows a **Closed** banner.

Diagrams (PlantUML, in `design/final/`):

- `data-model.puml` — class diagram of the database
- `architecture.puml` — component diagram of the existing system
- `sequence.puml` — sequence diagram for F1

---

## 1. Existing system

### 1.1 Data model (`design/final/data-model.puml`)

The class diagram shows the eight Prisma models in `prisma/schema.prisma` and how they relate. A **Group** is the root: it owns its **Participants**, **Expenses** and **Activity** log entries, and deleting a group cascades to all of them. Each **Expense** has one payer (a Participant) and is split across participants through the join table **ExpensePaidFor**, which has a composite primary key `(expenseId, participantId)` and a `shares` value whose meaning depends on the expense's `SplitMode` enum (`EVENLY`, `BY_SHARES`, `BY_PERCENTAGE`, `BY_AMOUNT`). An Expense can have an optional **Category**, any number of **ExpenseDocuments** (uploaded receipt images), and, if its `RecurrenceRule` is not `NONE`, one **RecurringExpenseLink** that records when the next occurrence is due. **Activity** rows record what happened in a group (`ActivityType`: `UPDATE_GROUP`, `CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE`, `SCHEDULE_GROUP_DELETION`, `RESTORE_GROUP`). Their `participantId` and `expenseId` are plain strings with no foreign key, so a log entry survives after the expense it mentions is deleted. The diagram also points out that `Group.deleteAt` already implements a nullable-timestamp "state" flag. F1 copies that pattern, and its additions (`Group.closedAt`, the two new `ActivityType` values) are drawn in the diagram marked `<<F1>>`.

### 1.2 Architecture (`design/final/architecture.puml`)

The component diagram shows how the layers call each other. In the **browser**, client components (`src/app/**/page.client.tsx`, forms, lists) use the shared UI components in `src/components` and talk to the server almost entirely through the **tRPC React client** (`src/trpc/client.tsx`). That client batches calls over HTTP to `/api/trpc` and serializes them with superjson. On the **Next.js server**, the route handler `src/app/api/trpc/[trpc]/route.ts` hands each request to `appRouter` (`src/trpc/routers/_app.ts`), which nests the `groups` router (with `expenses`, `balances`, `stats` and `activities` sub-routers) and the `categories` router. Each procedure validates its input with zod, often reusing `groupFormSchema` / `expenseFormSchema` from `src/lib/schemas.ts`, and then calls a function in the **domain layer**, mainly `src/lib/api.ts` (plus `balances.ts`, `totals.ts` and `monthly-spending.ts` for calculations). `api.ts` is the only regular path to the database: it uses the Prisma client singleton in `src/lib/prisma.ts` (PrismaPg adapter), which talks to **PostgreSQL**. A few side paths skip tRPC:
- server actions call OpenAI for AI category and receipt extraction
- `/api/s3-upload` signs uploads that the browser sends straight to S3
- a daily Vercel Cron call to `/api/cron/purge-deleted-groups` runs `group-deletion.ts`
- the CSV/JSON export routes query Prisma directly

The Prisma CLI applies `prisma/migrations` and generates the client during `npm install` (`postinstall`). The planned `groups.close` / `groups.reopen` procedures are drawn in the `groups router` box marked `<<F1>>`.

### 1.3 Trace: "add an expense" from the React form to the database

1. **Page.** `src/app/groups/[groupId]/expenses/create/page.tsx` (server component) reads the runtime feature flags and renders `CreateExpenseForm`.
2. **Container.** `src/app/groups/[groupId]/expenses/create-expense-form.tsx` loads the group (`trpc.groups.get`) and categories (`trpc.categories.list`). It creates the expense id up front with `randomId()`, gets `trpc.groups.expenses.create.useMutation()`, and renders `ExpenseForm`.
3. **Form.** `src/app/groups/[groupId]/expenses/expense-form.tsx` is a react-hook-form validated client-side with `zodResolver(expenseFormSchema)` from `src/lib/schemas.ts`. On submit, `submit()` converts amounts to minor units, cleans up the currency fields, and calls `onSubmit(values, activeUserId)`.
4. **tRPC client.** `createExpenseMutateAsync({ groupId, expenseFormValues, participantId, expenseId })` goes through `src/trpc/client.tsx` (`httpBatchLink`, superjson) as `POST /api/trpc/groups.expenses.create`.
5. **Route handler.** `src/app/api/trpc/[trpc]/route.ts` calls `fetchRequestHandler` with `appRouter` and `createTRPCContext` (`src/trpc/init.ts`).
6. **Routers.** `src/trpc/routers/_app.ts` → `groups/index.ts` → `groups/expenses/index.ts` → `create: createGroupExpenseProcedure`.
7. **Procedure.** `src/trpc/routers/groups/expenses/create.procedure.ts` validates the input again on the server (`groupId`, `expenseFormSchema`, optional `participantId`, `expenseId` matching a 21-character nanoid) and calls `createExpense(...)`.
8. **Domain.** `createExpense` in `src/lib/api.ts`:
   - calls `getGroup(groupId)` and checks that the payer and every paid-for participant belong to the group
   - calls `logActivity(..., CREATE_EXPENSE)`, which inserts an `Activity` row
   - builds a `RecurringExpenseLink` payload if a recurrence is set
   - calls `prisma.expense.create` with nested `paidFor.createMany`, `documents.createMany` and `recurringExpenseLink.create`
9. **Data access.** `src/lib/prisma.ts` provides the `PrismaClient` (generated in `src/generated/prisma`) with the `@prisma/adapter-pg` driver adapter, which runs the INSERTs against **PostgreSQL** (`Expense`, `ExpensePaidFor`, `ExpenseDocument`, `RecurringExpenseLink`, `Activity`).
10. **Back in the browser.** The mutation resolves. `create-expense-form.tsx` invalidates `groups.expenses` and `groups.stats`, then redirects with `router.push('/groups/{id}')`.

---

## 2. Existing code I will change

| File | Change |
|---|---|
| `prisma/schema.prisma` | Add `Group.closedAt DateTime?`; add `CLOSE_GROUP`, `REOPEN_GROUP` to `ActivityType`. |
| `prisma/migrations/<timestamp>_add_group_closed_at/migration.sql` | New migration (generated). |
| `src/lib/api.ts` | New `closeGroup`, `reopenGroup`, `GroupClosedError`, `assertGroupOpen`. Add the guard to `createExpense`, `updateExpense`, `deleteExpense`. Filter closed groups out of `createRecurringExpenses`. |
| `src/trpc/routers/groups/close.procedure.ts` (new) | `closeGroupProcedure` |
| `src/trpc/routers/groups/reopen.procedure.ts` (new) | `reopenGroupProcedure` |
| `src/trpc/routers/groups/index.ts` | Register `close` and `reopen`. |
| `src/trpc/routers/groups/expenses/create.procedure.ts`, `update.procedure.ts`, `delete.procedure.ts` | Turn `GroupClosedError` into `TRPCError({ code: 'FORBIDDEN' })`. |
| `src/components/close-group-button.tsx` (new) | Close/Reopen toggle with a confirmation dialog. |
| `src/app/groups/[groupId]/group-header.tsx`, `group-tabs.tsx` | Render `CloseGroupButton` next to `ShareButton`. The layout must not squeeze the tab bar: the row wraps (`flex-wrap`) and the tabs keep their full width (`min-w-fit`), so all labels stay visible and the buttons move to a second line when there is no room. |
| `src/app/groups/[groupId]/closed-group-notice.tsx` (new) | "Closed" banner, modelled on `delete-group-notice.tsx`. |
| `src/app/groups/[groupId]/layout.client.tsx` | Render `<ClosedGroupNotice />` under `<DeleteGroupNotice />`. |
| `src/app/groups/[groupId]/expenses/expense-form.tsx`, `src/components/delete-popup.tsx` | Show the server's closed-group error as a toast on a rejected create, save or delete (no controls are disabled). `submit()` has no catch today. The delete popup closes after a rejected delete so the toast is visible. |
| `src/app/groups/[groupId]/activity/activity-item.tsx` | Messages for `CLOSE_GROUP` / `REOPEN_GROUP`. |
| `messages/en-US.json` (and the other locale files, which fall back to English) | `ClosedGroupNotice.*`, `CloseGroupButton.*`, `Activity.groupClosed`, `Activity.groupReopened`, error toast text. |
| `src/lib/api.test.ts` | Unit tests for the guard and the recurring-expense filter. |

---

## 3. Requirements

### Functional requirements

**FR1 — Close a group**
- **Given** an open group
- **When** a user clicks **Close group** and confirms
- **Then** the group's `closedAt` is set to the current time, a `CLOSE_GROUP` activity is logged, and the button changes to **Reopen group**.

**FR2 — Closed banner**
- **Given** a closed group
- **When** any page under `/groups/{groupId}` is loaded
- **Then** a **Closed** banner (with the close date and a Reopen button) is shown, and viewing expenses, balances, stats, activity and exports still works; the expense controls stay visible and enabled, and any rejected change shows the server's error message (FR3).

**FR3 — Server rejects expense changes**
- **Given** a closed group
- **When** a `groups.expenses.create`, `update` or `delete` request is sent for that group (from a stale tab or directly to `/api/trpc`)
- **Then** the server responds with `FORBIDDEN` ("This group is closed."), and no `Expense`, `ExpensePaidFor`, `ExpenseDocument`, `RecurringExpenseLink` or `Activity` row is written.

**FR4 — No recurring expenses while closed**
- **Given** a closed group with a recurring expense whose next occurrence is due
- **When** any group's expense list or recurring stats are loaded (which triggers `createRecurringExpenses`)
- **Then** no new occurrence is created for the closed group, and other groups' recurring expenses are still created as before.

**FR5 — Reopen a group**
- **Given** a closed group
- **When** a user clicks **Reopen group**
- **Then** `closedAt` is cleared, a `REOPEN_GROUP` activity is logged, the banner disappears, and expenses can be created, edited and deleted again. Recurring expenses that came due while the group was closed are created the next time an expense list loads (existing catch-up behaviour, see §4.5).

### Non-functional requirement

**NFR1 — Server-side enforcement (integrity).** The closed check is enforced in `src/lib/api.ts`, which every expense write path goes through (all three tRPC procedures and recurring-expense creation), not only in the UI. It must hold for a request sent directly to `/api/trpc`. Unit tests in `src/lib/api.test.ts` cover create, update, delete and recurring creation against a closed group.

### Out of scope

- Who is allowed to close or reopen (the app has no accounts; anyone with the link can, as with every other action).
- Blocking group settings edits (name, currency, participants) or group deletion while closed.
- Settling or archiving balances automatically when closing.
- Creating, on reopen, the recurring occurrences that were skipped while the group was closed, or deliberately dropping them (see §4.5; existing behaviour is kept).
- Closing several groups at once from the groups list, or showing closed state there.

---

## 4. Design

### 4.1 Database

`prisma/schema.prisma`:

```prisma
model Group {
  // ...existing fields
  deleteAt     DateTime?
  closedAt     DateTime?   // null = open; set = closed since this time
}

enum ActivityType {
  // ...existing values
  CLOSE_GROUP
  REOPEN_GROUP
}
```

A nullable timestamp, rather than a boolean, matches `deleteAt`, gives the banner a "closed on …" date, and needs no default or backfill: every existing group starts open (`NULL`).

**Migration name:** `add_group_closed_at`, created with `npx prisma migrate dev --name add_group_closed_at`. This produces `prisma/migrations/<timestamp>_add_group_closed_at/migration.sql`:

```sql
-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'CLOSE_GROUP';
ALTER TYPE "ActivityType" ADD VALUE 'REOPEN_GROUP';

-- AlterTable
ALTER TABLE "Group" ADD COLUMN "closedAt" TIMESTAMP(3);
```

### 4.2 Domain layer (`src/lib/api.ts`)

```ts
export class GroupClosedError extends Error {
  constructor() { super('This group is closed.') }
}

function assertGroupOpen(group: { closedAt: Date | null }) {
  if (group.closedAt) throw new GroupClosedError()
}

export async function closeGroup(groupId: string, participantId?: string)
export async function reopenGroup(groupId: string, participantId?: string)
```

- `closeGroup` / `reopenGroup` use one conditional `prisma.group.updateMany`, like `scheduleGroupDeletion`. The condition is `where: { id, closedAt: null }` for close and `{ id, closedAt: { not: null } }` for reopen, so double clicks or two tabs can't both succeed. If `count === 0`, they look the group up to throw either "Invalid group ID" or "already closed/open". On success they log `CLOSE_GROUP` / `REOPEN_GROUP`.
- **`createExpense`** calls `assertGroupOpen(group)` right after `getGroup`, before `logActivity`.
- **`updateExpense` / `deleteExpense`**: these look up the expense by `id` only and never check that it belongs to `groupId` (an existing gap). The guard therefore loads the expense, requires `existingExpense.groupId === groupId`, and checks `closedAt` on that group. Otherwise a caller could pass the id of some open group together with an expense from a closed group. `deleteExpense` must also run the check before its `logActivity` call.
- The guard is check-then-write, not atomic. A close that lands between the check and the insert can let one expense through. That is acceptable for this feature; the cost of fixing it with a transaction and row lock is noted as out of scope.

### 4.3 tRPC procedures and validation

| Procedure | Input (zod) | Behaviour |
|---|---|---|
| `groups.close` (`close.procedure.ts`) | `z.object({ groupId: z.string().min(1), participantId: z.string().optional() })` | `closeGroup(...)`. "Invalid group ID" → `NOT_FOUND`; "already closed" → `CONFLICT`. |
| `groups.reopen` (`reopen.procedure.ts`) | same | `reopenGroup(...)`, same error mapping. |
| `groups.expenses.create` / `update` / `delete` | unchanged | Catch `GroupClosedError` → `throw new TRPCError({ code: 'FORBIDDEN', message: 'This group is closed.' })`. |
| `groups.get` | unchanged | Already returns the whole `Group` row, so `closedAt` reaches the client with no change. |

`FORBIDDEN` matches how `src/trpc/routers/groups/delete.procedure.ts` (group deletion, not the expense delete procedure) already rejects a disabled action. The input shape is the same as `restore.procedure.ts`.

### 4.4 UI change

- **`CloseGroupButton`** (`src/components/close-group-button.tsx`), rendered in `group-header.tsx` next to `ShareButton`, so it is visible on every group tab. Its label comes from `group.closedAt` ("Close group" / "Reopen group"). Close asks for confirmation first with a dialog (`components/ui/dialog.tsx`), since `confirm()` isn't used in this codebase; Reopen does not. It sends the active participant id from `useActiveUser(groupId)`, then `utils.groups.invalidate()`. Errors show a destructive toast.
- **`ClosedGroupNotice`** (`src/app/groups/[groupId]/closed-group-notice.tsx`), a `Card` banner built like `DeleteGroupNotice`. It reads `useCurrentGroup()`, returns `null` unless `group.closedAt`, and shows "This group was closed on {date}. Expenses can't be added, edited or deleted." with a Reopen button. It is mounted in `layout.client.tsx`.
- **Controls stay enabled.** Create expense, Create from receipt, Mark as paid, Save and Delete are not hidden or disabled while the group is closed. `expense-form.tsx` and the delete popup catch the `GroupClosedError` (`FORBIDDEN`) the server returns and show its message ("This group is closed. Reopen it to add, edit or delete expenses.", from `messages/en-US.json`) in a destructive toast. The form keeps its values, so nothing the user typed is lost, and the delete popup closes so the toast is visible.
- **Header layout.** The header row (`group-header.tsx`) uses `flex-wrap`, and the tabs (`group-tabs.tsx`) use `min-w-fit`, so the Close/Reopen and Share buttons never clip the tab labels.
- **Activity feed.** `activity-item.tsx` adds branches for the two new types, using the `Activity.groupClosed` / `Activity.groupReopened` messages.

### 4.5 Do recurring expenses need the guard? — **Yes**

`createRecurringExpenses()` in `src/lib/api.ts` is a **global** sweep. Whenever *any* group's expense list (`getGroupExpenses`) or recurring stats (`getActiveRecurringExpenses`) is loaded, it finds every due `RecurringExpenseLink` across *all* groups and inserts the next `Expense` rows directly with `prisma.$transaction`. It never goes through `createExpense`, so the guard in `createExpense` does not cover it, and a closed group would keep gaining rent, subscriptions and so on. The fix is one extra filter on the query:

```ts
prisma.recurringExpenseLink.findMany({
  where: {
    nextExpenseCreatedAt: null,
    nextExpenseDate: { lte: utcDateFromLocal },
    currentFrameExpense: { group: { closedAt: null } },
  },
  ...
})
```

`RecurringExpenseLink.groupId` has no relation in the schema, so the filter goes through `currentFrameExpense.group`. Links in a closed group stay "open" (`nextExpenseCreatedAt` null), so the series is paused rather than ended.

**On reopen:** the existing catch-up loop (`while (newExpenseDate < now)`) will then create every occurrence missed while the group was closed, with their original dates. This is the same thing that already happens when nobody opens an app instance for a while, so this plan keeps that behaviour. A "skip missed occurrences on reopen" option (moving `nextExpenseDate` forward in `reopenGroup`) is listed as out of scope.

### 4.6 Sequence diagram

`design/final/sequence.puml` shows:
1. closing a group, from the button through `groups.close`, `closeGroup`, the conditional UPDATE and the `CLOSE_GROUP` activity, to the refetch that shows the banner
2. an expense create while closed, rejected by `assertGroupOpen` in `api.ts` and returned as `FORBIDDEN` with nothing written
3. an expense update/delete while closed: the expense is loaded, its own `groupId` is checked against the request, then `closedAt` is checked
4. `createRecurringExpenses` skipping closed groups (the `closedAt = null` filter in the query)
5. reopening the group (`groups.reopen`, conditional UPDATE, `REOPEN_GROUP`, banner removed), followed by the catch-up of missed recurring expenses.

`data-model.puml` and `architecture.puml` describe the existing system, but also show the F1 additions (`Group.closedAt`, `CLOSE_GROUP`/`REOPEN_GROUP`, `groups.close`/`groups.reopen`) marked `<<F1>>`.

---

## 5. Test results

Run on 2026-12-08 with `npm test` (Jest, 44 suites, 542 tests, all passed; each test runs in two timezone projects) and `npm run check-types` (no errors). The tests below are in `src/lib/api.test.ts` (`closed groups (F1)`) and `src/trpc/routers/groups/group-state-error.test.ts`. The Jest tests mock Prisma. A separate manual run against the real database is listed at the end.

| Requirement | Test | Result |
|---|---|---|
| FR1 Close a group | `closeGroup closes an open group and logs CLOSE_GROUP` | Pass |
| FR1 Close a group (already closed / unknown) | `closeGroup rejects an unknown or already closed group without logging` | Pass |
| FR3 / NFR1 Reject create | `createExpense rejects a closed group and writes nothing` | Pass |
| FR3 Open groups unaffected | `createExpense still works on an open group` | Pass |
| FR3 / NFR1 Reject update | `updateExpense rejects an expense of a closed group and writes nothing` | Pass |
| FR3 / NFR1 Reject delete | `deleteExpense rejects an expense of a closed group and deletes nothing` | Pass |
| NFR1 Check the expense's own group | `deleteExpense checks the expense's own group, not the groupId it was sent with` | Pass |
| NFR1 Shared helper | `assertGroupOpen throws GroupClosedError only when closedAt is set` | Pass |
| FR3 Server returns `FORBIDDEN` | `toTRPCGroupStateError maps GroupClosedError to FORBIDDEN with the closed message` | Pass |
| FR1 / FR5 error codes | `toTRPCGroupStateError maps unknown groups to NOT_FOUND and state conflicts to CONFLICT` | Pass |
| FR3 Error shown to the user | `isGroupClosedError is true only for FORBIDDEN tRPC errors` | Pass |
| FR2 `closedAt` reaches the client | `getGroup returns closedAt ...` and `getGroup loads whole group rows ...` | Pass |
| FR4 No recurring expenses while closed | `does not create recurring expenses for closed groups` | Pass |
| FR5 Reopen a group | `reopenGroup reopens a closed group and logs REOPEN_GROUP; an open group is rejected` | Pass |
| FR2 Closed banner; controls stay enabled | Manual check: banner shows; add, edit and delete are each rejected with an error message while closed, and work after reopening. | Manual check (not run by Claude; no browser available) |

**Manual check against the real database** (script run once, then deleted): on the closed group `final-demo`, `createExpense`, `deleteExpense` and a delete that names a different group were all rejected with `GroupClosedError`, and the expense count did not change. After `reopenGroup`, create and delete worked; a second `closeGroup` failed with "Group is already closed".
