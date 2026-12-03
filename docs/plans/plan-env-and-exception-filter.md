# Plan: Env validation and global Prisma exception filter

**Source:** item 1 in `docs/notes/backend-improvements.md`
**Date:** 2026-12-02

## Current state

- `ConfigModule.forRoot({ isGlobal: true })` has no validation, and `ConfigService` is never used.
- Env vars are read directly from `process.env` in four places: `PORT` (`main.ts`), `JWT_SECRET` (`auth.guard.ts`), `UPLOADS_DIR` (`storage.service.ts`), `DATABASE_URL` (`db.service.ts`, which throws its own error if missing).
- A missing `JWT_SECRET` does not fail at boot: the guard reads it per request, so every protected call returns 401. `auth.module.ts` has a commented-out `secret:` line; check how the token is signed.
- Prisma errors are handled locally in two places: P2002 to `ConflictException({ type: 'email-exists' })` in `patient.service.ts`, and P2025 to a 404 in `patient-document.service.ts`. Everything else becomes a plain 500.
- Existing error bodies use a `{ type: '...' }` shape (`email-exists`, `device-unavailable`, `provider-not-found`). The web app likely depends on it, so the filter must not change those bodies.
- E2E specs build the app from `AppModule` and add their own pipes, so anything registered only in `main.ts` is not seen by e2e. The filter must be registered with `APP_FILTER` in `AppModule`.

## Decisions (change if you disagree)

1. Use `class-validator` for the env schema, not zod, to avoid a new dependency.
2. Do not unify error shapes. Only Prisma errors get the new shape.
3. `JWT_SECRET` is required in every environment, including tests.

## Implementation Phases

### Phase A: Env validation

**Goal:** The app refuses to boot with a clear message when required config is missing or malformed.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: unit test for `validateEnv` covering valid input, missing `DATABASE_URL`, missing `JWT_SECRET`, `PORT` coerced to a number, non-numeric `PORT`.
- [x] Add `src/config/env.validation.ts` with a typed `Env` class (`class-validator` + `class-transformer`): `DATABASE_URL` and `JWT_SECRET` required; `PORT` defaults to 3003; `UPLOADS_DIR` defaults to `uploads`.
- [x] Wire it: `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })`.
- [x] Replace `process.env` reads with `ConfigService<Env, true>` in `main.ts`, `auth.guard.ts`, `storage.service.ts` and `db.service.ts`; drop the manual throw in `DbService`; remove the commented-out `secret:` line in `auth.module.ts`.
- [x] Confirm the vitest e2e config provides `DATABASE_URL` and `JWT_SECRET`, since validation now runs when `AppModule` loads.
- [x] Add the API vars to the root `.env.example` (it only had the docker vars; `.env` and `.env.example` live in the root, and `ConfigModule` reads the root `.env`) and update `apps/api/CLAUDE.md`.

**Tests:** Unit tests for `validateEnv`; the full e2e suite still passes with validation on.

**Definition of Done:** Starting the API without `JWT_SECRET` or `DATABASE_URL` fails at boot with a readable message; all env access goes through `ConfigService`; tests pass.

### Phase B: Global exception filter with Prisma mapping

**Goal:** Prisma errors that escape a service return a meaningful status instead of a generic 500, with no change to existing bodies.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: unit test for the filter using a fake `ArgumentsHost` for each code in the table below and for the unknown-code fallback; an e2e test where a route hitting a Prisma error returns the mapped status.
- [x] Implement `src/common/filters/prisma-exception.filter.ts` with `@Catch(Prisma.PrismaClientKnownRequestError)`. Nest's default handling already covers `HttpException` and unknown errors, so only Prisma errors need a filter. Log 5xx with the stack through `Logger`; do not log 4xx.
- [x] Register it with an `APP_FILTER` provider in `AppModule`.
- [x] Keep the local P2002 and P2025 mappings in `patient.service.ts` and `patient-document.service.ts`: they return specific `type` values. The filter is a safety net.
- [x] Update `apps/api/CLAUDE.md` with the mapping table and tick item 1 in `docs/notes/backend-improvements.md`.

| Prisma code            | Status | Body                                               |
| ---------------------- | ------ | -------------------------------------------------- |
| P2002 (unique)         | 409    | `{ statusCode, type: 'unique-violation', fields }` |
| P2025 (not found)      | 404    | `{ statusCode, type: 'not-found' }`                |
| P2003 (foreign key)    | 409    | `{ statusCode, type: 'foreign-key-violation' }`    |
| P2000 (value too long) | 400    | `{ statusCode, type: 'value-too-long' }`           |
| Anything else          | 500    | generic message, no DB details leaked              |

**Tests:** Filter unit tests per code; one e2e check of the mapped status.

**Definition of Done:** An unhandled Prisma error returns the mapped status and body; existing `type` bodies (`email-exists`, `device-unavailable`, ...) are unchanged; tests pass.

## Final verification

- [ ] `npm run test:api` and `npm run test:e2e:api` pass.
- [ ] `npm run lint` and `npm run build` pass.
- [ ] Starting the API without `JWT_SECRET` fails at boot with a readable message.
- [ ] Web still shows the right messages for `email-exists` and the other `type` values.

Work one task at a time and confirm before moving to the next.
