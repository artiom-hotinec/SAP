# Plan: Logger, request ID and access log

**Source:** item 2 in `docs/notes/backend-improvements.md`
**Date:** 2026-12-03
**Status:** plan only, nothing implemented yet.

## Current state

- `main.ts` uses Nest's default logger. Only `PrismaExceptionFilter` creates a `Logger`.
- Nothing logs requests, so a 500 in production can't be tied to a request.
- E2E specs build the app from `AppModule`, so anything registered only in `main.ts` is not seen by e2e. The middleware must be registered in `AppModule`.
- `req.session` is set by `AuthGuard`, so it is available when the response finishes.
- `GET /patients?q=` carries patient names in the query string, so URLs can't be logged as they are.

## Decisions (change if you disagree)

1. Every request gets an ID, returned in the `x-request-id` response header and added to every log line written while handling it.
2. Reuse an incoming `x-request-id` only if it matches `^[A-Za-z0-9._-]{1,64}$`; otherwise generate `randomUUID()`. This stops log injection through a crafted header.
3. Keep Nest's `Logger`; no `pino` now. `AppLogger` is the single place to swap later.
4. The request context is a small `AsyncLocalStorage` store, not `nestjs-cls`, so there is no new dependency.
5. The access log is written by the middleware on response `finish`, not by an interceptor. Guards run before interceptors, so an interceptor would miss the 401/403 from `AuthGuard` and unknown routes (404).
6. The access log uses an allow-list: `method`, route pattern, `status`, `durationMs`, `requestId`, `userId` when signed in. Never bodies, cookies, `authorization`, query strings, names, emails or phone numbers.
7. Level by status: 2xx/3xx `log`, 4xx `warn`, 5xx `error`. `/api/docs*` is skipped.
8. Error bodies and the OpenAPI schema don't change. The ID goes in a header only.

## Implementation Phases

### Phase A: Request context and request-ID middleware

**Goal:** Every response carries `x-request-id`, and code inside a request can read the ID.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: unit tests for the middleware. A valid incoming ID is reused. A missing or malformed ID (too long, bad characters) is replaced. The response header is set. The store holds the ID inside `next()`.
- [x] Add `src/common/request-context/request-context.ts`: `AsyncLocalStorage` store and `getRequestId()`.
- [x] Add `src/common/request-context/request-id.middleware.ts`: set `req.id`, set the header, run `next()` inside the store.
- [x] Make `AppModule` implement `NestModule` and apply the middleware with `forRoutes('*')` in `configure()`.
- [x] E2E: an unauthenticated 401 route returns `x-request-id`; sending a valid one returns the same value.

**Tests:** Middleware unit tests and the e2e check above; the existing e2e suites still pass.

**Definition of Done:** Every response, including 401 and 404, has `x-request-id`; a valid incoming value is echoed; junk values are replaced.

### Phase B: Logger with the request ID and `LOG_LEVEL`

**Goal:** Every log line includes the request ID, in a format that suits the environment.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: unit test that `AppLogger` adds `requestId` inside the store and adds nothing outside it.
- [x] Add `src/common/logger/app.logger.ts`: `AppLogger extends ConsoleLogger`, adds `requestId` from the store.
- [x] Add `LOG_LEVEL` (`error|warn|log|debug|verbose`, default `log`) to `src/config/env.validation.ts`, its unit test and the root `.env.example`.
- [x] In `main.ts`, create the app with `logger: new AppLogger(...)`: JSON output when `NODE_ENV=production`, colored output otherwise, levels from `LOG_LEVEL`.
- [x] Check that the `PrismaExceptionFilter` log lines now show the ID, without changing the filter (covered by a unit test in `app.logger.spec.ts`).

**Tests:** `AppLogger` unit test and the `validateEnv` cases for `LOG_LEVEL` (valid value, invalid value, default).

**Definition of Done:** Starting with `LOG_LEVEL=warn` hides `log` lines; a log line written during a request has its `requestId`.

### Phase C: Access log

**Goal:** One line per finished request, with nothing sensitive in it.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: the line has the route pattern (`/patients/:id/notes`) and no query string; the level follows the status (2xx `log`, 4xx `warn`, 5xx `error`); `userId` appears only when `req.session` is set; `/api/docs*` is skipped.
- [x] In the middleware, on `res.on('finish')`, log `method`, route pattern, `status`, `durationMs`, `requestId`, `userId`. For a route that did not match, log the method and a fixed `unmatched` path, never the raw URL.
- [x] Confirm that a request with `?q=John`, a body and a cookie produces a line with none of them (covered by `test/access-log.e2e-spec.ts` rather than by hand).

**Tests:** The unit tests above plus an e2e request with a query string and a bad cookie.

**Definition of Done:** 401 and 404 responses are logged, and no body, query string or cookie value appears in any line.

### Phase D: Docs

**Goal:** The docs describe the new behaviour.
**Impacts:** Docs
**Tasks:**

- [x] Update `apps/api/CLAUDE.md`: add a "Logging" section (header, log format, `LOG_LEVEL`, what is never logged), and update the `src/common/` and `src/main.ts` lines in "Structure".
- [x] Tick item 2 in `docs/notes/backend-improvements.md`.
- [x] Run `npm run test:api`, `npm run test:e2e:api`, `npm run lint` and `npm run build`; the OpenAPI schema is unchanged.

**Definition of Done:** All checks pass and the docs match the code.

## Not in scope

- Forwarding the ID from `apps/web`. Next's `/api/*` rewrite passes headers through, so the browser or web server can send `x-request-id` later without API changes.
- `nestjs-pino`, log shipping and tracing (Part 1, "Observability" in `docs/notes/backend-improvements.md`).
- An interceptor. Add one only if we later need handler-level data.

## Open questions

1. Is `x-request-id` the header name you want, or `x-correlation-id`?
2. Should `userId` be in the access log? It helps support, and it is an internal ID, not personal data.
3. Do we want a separate `LOG_FORMAT` (`json|pretty`) rather than tying the format to `NODE_ENV`?
