# AI Log

## 1. Data model class diagram

**Prompt:** "Read prisma/schema.prisma and write design/final/data-model.puml, a PlantUML class diagram of all models (Group, Participant, Expense, ExpensePaidFor, Category, ExpenseDocument, RecurringExpenseLink, Activity), their main fields and types, the enums (SplitMode, RecurrenceRule, ActivityType), and all relationships with multiplicities. Do not commit or push."

**AI output:** Created `design/final/data-model.puml` with all 8 models (fields, types, defaults, PK/FK/unique markers), the 3 enums, and relationships with multiplicities (cascade deletes drawn as composition). It also flagged ID fields that have no foreign key (`Expense.recurringExpenseLinkId`, `RecurringExpenseLink.groupId`, `Activity.participantId`/`expenseId`) and the `categoryId` default of 0 on an optional relation.

**Fix:** The diagram itself needed no changes. The VS Code preview (Alt+D) showed a blank dark screen because Java, Graphviz and PlantUML weren't installed inside the dev container. The AI's first install command used OpenJDK 17, which Debian 13 (trixie) doesn't provide, so it was corrected to `sudo apt-get install -y openjdk-21-jre-headless graphviz plantuml`. After installing those and reloading the window, the preview rendered.

## 2. Architecture component diagram

**Prompt:** "Inspect src/app, src/components, src/trpc/routers and src/lib (including schemas.ts), plus Prisma and the database. Write design/final/architecture.puml, a PlantUML component diagram of the existing system with arrows showing which layer calls which. Do not commit or push."

**AI output:** Created `design/final/architecture.puml`, a component diagram based on the actual imports in the code. It groups the system into Browser (client components, shared UI, tRPC React client, localStorage), Presentation (server pages/layouts, cached-functions, server actions), Route Handlers (`/api/trpc`, `/api/s3-upload`, `/api/cron/purge-deleted-groups`, `/api/health`, CSV/JSON export), API Layer (tRPC `appRouter` and the groups/expenses/balances/stats/activities/categories routers), Domain/Service Layer (`schemas.ts`, `api.ts`, balance/total calculations, recurrence, group deletion, health, config, OpenAI client, `prisma.ts`), the generated Prisma client, Prisma tooling, and the external systems (PostgreSQL, S3, OpenAI, analytics). Arrows go from caller to callee; dashed arrows mean the code only uses the zod schemas or their types. It notes that the export routes and the group purge query Prisma directly instead of going through `api.ts`.

**Fix:** The first render used right-angle (ortho) line routing, which left the arrow labels floating away from their lines. Removing `skinparam linetype ortho` fixed it. The file passes `plantuml -checkonly`.

## 3. Feature plan for F1 "Close group"

**Prompt:** "I am adding F1 "Close group" (a Close/Reopen button; while closed the server rejects new, edited or deleted expenses; the page shows a Closed banner). Write docs/final/feature-plan.md using this outline: 1. Existing system (explain each diagram in a paragraph, and trace "add an expense" from the React form to the database naming real files), 2. Existing code I will change, 3. Requirements (3-5 FRs in Given/When/Then, one NFR, out of scope), 4. Design (database field and migration name, tRPC procedures and validation, UI change, sequence diagram in design/final/sequence.puml). Check whether recurring expense creation needs the guard too. Do not commit or push."

**AI output:** Created `docs/final/feature-plan.md` and `design/final/sequence.puml`. The plan explains the data-model and architecture diagrams, traces "add an expense" through 10 real files (create page → `create-expense-form.tsx` → `expense-form.tsx` → tRPC client → `/api/trpc` route → routers → `create.procedure.ts` → `createExpense` in `api.ts` → `prisma.ts` → PostgreSQL), lists the files to change, gives 5 Given/When/Then FRs, 1 NFR (server-side enforcement) and an out-of-scope list. The design adds `Group.closedAt DateTime?` plus `CLOSE_GROUP`/`REOPEN_GROUP` activity types (migration `add_group_closed_at`), `groups.close`/`groups.reopen` procedures, a `GroupClosedError` guard in `api.ts` mapped to tRPC `FORBIDDEN`, a Close/Reopen button in the group header, and a `ClosedGroupNotice` banner. Recurring check: **yes, the guard is needed**. `createRecurringExpenses()` runs for all groups whenever any group's expenses load and inserts expenses directly, skipping `createExpense`, so the plan adds a `currentFrameExpense.group.closedAt = null` filter. It also found that `updateExpense`/`deleteExpense` never check that the expense belongs to the given `groupId`, so the guard must check the expense's own group.

**Fix:** In the sequence diagram, changed the database reply from "count = 1" to "rows updated (count)" so it doesn't contradict the `count = 0` branch, and changed the button's file label to `close-group-button.tsx`. Both `.puml` files pass `plantuml -checkonly`.

## 4. Review of final diagrams and feature plan

**Prompt:** "I would like for you to review the .puml files in the design/final folder as well as the docs/final/feature-plan.md. If you have any new suggestions I want you to ask me here with multiple choice options that I can click on. And record the new suggestions that I applied in the AI_LOG.md file. If you have any questions let me know before you begin"

**AI output:** Reviewed the three `.puml` files and the plan against `src/lib/api.ts` and the tRPC procedures, then asked four multiple-choice questions. Suggestions the user applied:
1. **Path fix:** plan §4.3 now says `src/trpc/routers/groups/delete.procedure.ts` (group deletion), because `delete.procedure.ts` could be mistaken for the expense delete procedure.
2. **Reopen and recurring expenses:** kept the existing catch-up behaviour, and made it explicit in FR5 and in the sequence diagram.
3. **Sequence diagram:** added three sections to `sequence.puml`: expense update/delete rejected while closed (checks the expense's own `groupId`, then `closedAt`), the recurring sweep as real messages (query filtered by `closedAt = null`), and a Reopen flow. Plan §4.6 lists all five sections.
4. **Diagrams show F1:** `data-model.puml` and `architecture.puml` mark the planned additions with `<<F1>>` (`Group.closedAt`, `CLOSE_GROUP`/`REOPEN_GROUP`, `groups.close`/`groups.reopen`), and plan §1.1, §1.2 and §4.6 mention it.

**Fix:** None needed. All three `.puml` files pass `plantuml -checkonly`.
