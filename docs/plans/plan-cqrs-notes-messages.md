# Plan: CQRS for `patient-note` and `patient-message`

**Scope:** `apps/api` only, the two modules below as a pilot. Other modules stay as they are.
**Date:** 2026-12-03
**Status:** plan only, nothing implemented yet.

## Current state

- `patient-note` and `patient-message` are each a controller plus one service (about 60 and 90 lines) that calls `DbService` directly.
- Each service has one read and one write:
  - Notes: `getNotes(patientId)` and `createNote(patientId, authorId, dto)`.
  - Messages: `getMessages(patientId)` and `sendMessage(patientId, userId, dto)`. `sendMessage` also resolves the provider from `userId` and throws 403 `Only providers can message patients`.
- Both services share the same private `assertPatientExists` (404) and a `toDto` mapper with a Prisma `include`.
- No spec files exist for these services. Behaviour is covered by `test/patient-note.e2e-spec.ts` and `test/patient-message.e2e-spec.ts`.
- `@nestjs/cqrs` is not installed. Version 12.1.x has peer deps `@nestjs/core`/`common` `^12` and `rxjs ^7.3`, so it fits Nest 12. `rxjs` is already a Nest dependency.

## Decisions (change if you disagree)

1. Use `@nestjs/cqrs` (`CqrsModule`, `CommandBus`, `QueryBus`) and not a hand-rolled bus.
2. Commands and queries only. No events or sagas now. Add an event, for example `NoteCreated`, only when something consumes it.
3. No change to routes, DTOs, status codes or error bodies. The generated OpenAPI schema (and the orval client in `apps/web`) must stay identical.
4. Controllers call the buses. Handlers hold the logic that is in the services today, and the services are deleted.
5. Both modules share the same patient-exists check. Put it in one shared query helper and don't copy it into four handlers (see Phase A).
6. Handlers use `DbService` directly. No repository layer.
7. Handlers return DTOs, as the services do today.

## Target layout

```
src/patient-note/
  commands/create-note.command.ts
  commands/create-note.handler.ts
  queries/get-notes.query.ts
  queries/get-notes.handler.ts
  note.mapper.ts            # noteInclude + toDto, moved out of the service
  patient-note.controller.ts
  patient-note.module.ts    # imports CqrsModule; providers = handlers
  dto.ts

src/patient-message/        # same shape: send-message.*, get-messages.*, message.mapper.ts
src/common/assert-patient-exists.ts   # shared helper
```

Naming: `CreateNoteCommand`, `GetNotesQuery`, `SendMessageCommand`, `GetMessagesQuery`. Each command or query is a plain class with `readonly` fields. Handlers are decorated with `@CommandHandler` / `@QueryHandler` and implement `ICommandHandler` / `IQueryHandler`.

## Implementation Phases

### Phase A: Install and shared pieces

**Goal:** The package is available and the shared check exists.
**Impacts:** Backend
**Tasks:**

- [ ] Run `npm i @nestjs/cqrs -w api`. Check that the build and lint still pass.
- [ ] Add `src/common/assert-patient-exists.ts`: `assertPatientExists(db, id)` throws `NotFoundException` when the patient is missing (same query as today).
- [ ] Confirm the current e2e suites for notes and messages pass before changing anything (baseline).

**Definition of Done:** Dependency installed, helper added, baseline green.

### Phase B: `patient-note`

**Goal:** Notes use queries and commands, with identical HTTP behaviour.
**Impacts:** Backend
**Tasks:**

- [ ] Move `noteInclude` and `toDto` to `note.mapper.ts`.
- [ ] Add `GetNotesQuery` and its handler (check the patient, `findMany`, order by `createdAt desc`, map).
- [ ] Add `CreateNoteCommand` (`patientId`, `authorId`, `body`) and its handler.
- [ ] Update the controller to inject `QueryBus` / `CommandBus` and call `execute`. Keep the decorators, types and return types as they are.
- [ ] Update the module: `imports: [DbModule, CqrsModule]`, `providers: [GetNotesHandler, CreateNoteHandler]`. Delete `patient-note.service.ts`.
- [ ] Add unit specs for the handlers with a mocked `DbService`: unknown patient gives 404, create passes the author, mapper falls back to the email when the name is empty.

**Tests:** `test/patient-note.e2e-spec.ts` passes unchanged. New handler unit specs pass.

**Definition of Done:** Notes e2e passes without edits, no service left in the module.

### Phase C: `patient-message`

**Goal:** Same conversion for messages.
**Impacts:** Backend
**Tasks:**

- [ ] Move `messageInclude` and `toDto` to `message.mapper.ts`.
- [ ] Add `GetMessagesQuery` and its handler.
- [ ] Add `SendMessageCommand` (`patientId`, `userId`, `body`) and its handler. Keep the order: patient check, provider lookup, 403, create.
- [ ] Update the controller and module, delete `patient-message.service.ts`.
- [ ] Add handler unit specs: unknown patient gives 404, non-provider gives 403 and nothing is created, direction is `PROVIDER_TO_PATIENT`.

**Tests:** `test/patient-message.e2e-spec.ts` passes unchanged, plus the new unit specs.

**Definition of Done:** Messages e2e passes without edits, no service left.

### Phase D: Verify and document

**Goal:** Nothing changed from the outside, and the docs match the code.
**Impacts:** Backend, docs
**Tasks:**

- [ ] Run `npm run test:api`, `npm run test:e2e:api`, `npm run lint` and `npm run build`.
- [ ] Check that the OpenAPI output is unchanged (`test/zz-schema.e2e-spec.ts` dumps it). A diff in the generated web client means a mistake.
- [ ] Update `apps/api/CLAUDE.md`: the Structure section (the `patient-note` / `patient-message` folders now have `commands/` and `queries/`, no service), plus a short "CQRS" section covering the convention (one file per command, query and handler; controllers use the buses; no events yet; how to add a handler to a module).
- [ ] Update the root `CLAUDE.md` only if the layout description there changes, and `DRAFT.md` if it describes these modules.

**Definition of Done:** All suites and the build pass, the schema is unchanged, the docs describe the new structure.

## Risks and open points

- **Overhead:** for two reads and two writes, CQRS adds files and indirection and gives little new behaviour today. This is a pilot to learn the pattern, and it only pays off if events or more modules follow.
- **Errors through the bus:** `NotFoundException` and `ForbiddenException` thrown in a handler propagate to the controller unchanged. The e2e tests will confirm it.
- **Request context:** the bus does not carry the HTTP session. The controller must pass `session.id` into the command, as it passes it to the service today.
- **Rollout:** after the pilot, decide whether to convert `facilities` and `device`, which have more write paths and error cases.
