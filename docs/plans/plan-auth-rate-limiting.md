# Plan: Rate limiting on auth routes

**Source:** item 5 in `docs/notes/backend-improvements.md` ("Rate limiting on auth routes (stand-in for reCAPTCHA)"; reCAPTCHA row in Part 3)
**Date:** 2026-12-09
**Status:** plan only, nothing implemented yet.

## Current state

- Six public auth routes in `apps/api/src/auth/auth.controller.ts`: `register`, `login`, `confirm-email`, `resend-confirmation`, `forgot-password`, `reset-password`. Nothing limits how often one client can call them.
- The only throttling is a 60 s per-user cooldown on resend-confirmation and forgot-password (`RESEND_COOLDOWN_MS`). It limits mail per user, not guesses per client. Login has no limit at all, so passwords can be brute-forced and `register` can be used to create accounts and send mail in bulk.
- `@nestjs/throttler` is not installed. `apps/api/src/main.ts` does not set `trust proxy`.
- The browser only talks to `apps/web`; Next rewrites `/api/*` to the API (`next.config.ts`). The API therefore sees the Next server's address as the socket peer. Checked on 2026-12-10 (Next 16.4.3 dev): Next does **not** add the client address to `X-Forwarded-For`; it passes an incoming header through unchanged and adds nothing when there is none. So with no proxy in front of Next, every client looks like `::1` to the API, and with `trust proxy` set to 1 a client could forge its address by sending its own `X-Forwarded-For`.
- E2E specs build the app with `Test.createTestingModule({ imports: [AppModule] })` (not `main.ts`) and call login/register many times from one IP, sequentially, against the real dev DB. A production-strength limit would break them.
- Item 8 of the order moves rate limiting to Redis. Done in `plan-redis.md` (with `REDIS_URL` set). Without it the counters live in process memory (the throttler default), which is correct for a single API instance and resets on restart.

## Decisions (change if you disagree)

1. Use `@nestjs/throttler` (in-memory storage). Redis storage is item 8, and swapping the storage later is a one-line provider change.
2. Do not apply a global limit. Only the auth controller is throttled (`ThrottlerGuard` on `AuthController` via `@UseGuards`), so existing routes behave as before. `logout` and `session` are excluded with `@SkipThrottle()`; the session check runs on page loads.
3. Limits per route, per client IP, window 60 s unless noted. Starting values, all overridable by env (decision 6):
   - `login`: 5 per minute. Stricter second bucket, below.
   - `register`: 5 per minute.
   - `forgot-password`, `resend-confirmation`: 3 per minute (each can send mail).
   - `confirm-email`, `reset-password`: 10 per minute (guessing a 256-bit token is hopeless; this is just a cap).
4. Login also gets an account-level bucket: 10 failed or total attempts per 15 minutes per normalized email, regardless of IP, so a distributed attack on one account is slowed. Done with a custom tracker (`ip:email` for the IP bucket is wrong; use a second named throttler whose `getTracker` reads `req.body.email`, lower-cased and trimmed, falling back to the IP). Trade-off: someone can lock a known email out of login for the window. Accepted for now, and documented; the user can still reset the password.
5. Over the limit the API returns `429 Too Many Requests` with a `Retry-After` header (the throttler sets it) and a JSON body `{ type: 'too-many-requests' }`, matching the `type` convention of other errors. The response must not reveal whether an email exists (the email bucket counts attempts for unknown emails too).
6. New env vars in `src/config/env.validation.ts` (validated, with defaults): `THROTTLE_ENABLED` (default `true`), `THROTTLE_LIMIT_MULTIPLIER` (default `1`), `TRUST_PROXY_HOPS` (default `0`). E2E setup sets `THROTTLE_ENABLED=false` by default; the new rate-limit spec turns it on with small limits. Document them in `.env.example`.
7. Client IP: set `trust proxy` to `TRUST_PROXY_HOPS` in the app bootstrap. Next adds no client address (see Current state), so the value depends on the environment. **Dev: `0`.** `req.ip` is the socket address, a forged `X-Forwarded-For` is ignored, and all dev clients share one per-IP bucket (fine for dev; use `THROTTLE_LIMIT_MULTIPLIER` if it gets in the way). **Production: `1`**, assuming a reverse proxy or load balancer in front of Next that appends the real client address to `X-Forwarded-For` and overwrites nothing the client could use, and an API that is reachable only through Next. Express then trusts the socket peer (Next) and takes the last header entry, the one the proxy added. This is an assumption to verify on the real deployment, since only dev was tested; per-IP limits are only meaningful there. The per-email bucket (decision 4) works in every environment. Because tests do not run `main.ts`, put the setting in a small `configureApp(app)` helper that both `main.ts` and the e2e setup can call.
8. Failed and successful requests both count. Not using `skipSuccessfulRequests`: it needs per-route logic and an attacker only cares about failures, but counting everything is simpler and the limits are well above normal use.
9. The limit applies before validation and before any DB work, so a flood is cheap to reject. Order: request ID middleware, then the throttler guard, then `ValidationPipe`.
10. A throttled request is written to the access log like any other (status 429). No extra logging of the email or IP beyond what the access log has.

## Implementation Phases

### Phase A: Dependency, config and client IP

**Goal:** The app can throttle, is configurable, and sees the real client IP.
**Impacts:** Backend, Config
**Tasks:**

- [x] `npm i @nestjs/throttler -w api` (check it supports NestJS 12 and ESM; if not, stop and report).
- [x] Tests first: `validateEnv` accepts and defaults `THROTTLE_ENABLED`, `THROTTLE_LIMIT_MULTIPLIER`, `TRUST_PROXY_HOPS`; rejects negative or non-numeric values.
- [x] Add the three vars to `Env`, `.env.example` and the "Environment" section of `apps/api/CLAUDE.md`.
- [x] Add `src/common/configure-app.ts` (`trust proxy` from env) and call it from `main.ts`.
- [x] Verify with the real stack (Next in front of the API): log `req.ip` once from a throwaway request and confirm it is the browser's address, and that a forged `X-Forwarded-For` header from the browser does not change it. Remove the temporary log. **Result (2026-12-10, dev):** failed with `TRUST_PROXY_HOPS=1`: Next adds no client address, so a plain request gave `::1` and a forged header was trusted (`9.9.9.9`). Decision 7 now sets dev to `0`. The production value `1` is unverified until a proxy exists (see Open question 3).

**Tests:** Env validation unit tests; existing suites still pass.

**Definition of Done:** Config is validated; dev uses `TRUST_PROXY_HOPS=0` so spoofed headers are ignored; the production value and its proxy assumption are written down (decision 7), and checked when a production proxy exists.

### Phase B: Throttler on the auth routes

**Goal:** The six public routes return 429 past their limits.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e, `test/rate-limiting.e2e-spec.ts`, throttling enabled with small limits): the Nth+1 login from one IP inside the window returns 429 with `Retry-After` and `{ type: 'too-many-requests' }`; each of the six routes has its own bucket (exhausting login does not block register); `GET /auth/session` and `logout` are never throttled; other controllers (`/statistics`) are never throttled; with `THROTTLE_ENABLED=false` nothing is limited; the window resets (use a 1 s test window or fake timers).
- [x] Tests first: account bucket. Attempts for the same email from different IPs (the spec sets `TRUST_PROXY_HOPS=1` and sends `X-Forwarded-For`, standing in for the production proxy) reach 429 after the limit; email case and spaces do not give a fresh bucket; an unknown email is limited the same as a known one (response and timing class identical).
- [x] Register `ThrottlerModule.forRootAsync` (named throttlers `default` for IP and `account` for email, limits from decision 3 and 4 times `THROTTLE_LIMIT_MULTIPLIER`, `skipIf` when disabled) in `AuthModule`; add `@UseGuards(AuthThrottlerGuard)` on `AuthController` and per-route `@Throttle` overrides; `@SkipThrottle()` on `logout` and `session`.
- [x] Add a `ThrottlerGuard` subclass (or exception filter) that maps `ThrottlerException` to `{ type: 'too-many-requests' }`; document the 429 in Swagger on the six routes.
- [x] Set `THROTTLE_ENABLED=false` in the e2e config so the existing specs are unaffected; run the whole e2e suite to confirm.
- [x] Regenerate the web API client (orval) and check that `apps/web` still builds.

**Tests:** The cases above plus the full existing unit and e2e suites.

**Definition of Done:** Limits hold per route and per account, other routes are untouched, existing tests pass unchanged.

### Phase C: Web handling

**Goal:** A throttled user sees a clear message instead of a generic error.
**Impacts:** Frontend
**Tasks:**

- [x] In the sign-in, register, forgot-password and reset-password features, map a 429 / `too-many-requests` to a short message ("Too many attempts. Try again in a minute."), using `Retry-After` for the number when present. Follow FSD in `apps/web/CLAUDE.md` and reuse the existing error display.
- [x] Check in the browser, signing in as `test@gmail.com` / `1234` per `CLAUDE.md`: submit a wrong password past the limit and see the message, then wait out the window and sign in. Do not create extra users; use the forgot-password and login forms only, and expect to wait for the window between runs.

**Definition of Done:** Each affected form shows the throttle message and recovers after the window.

### Phase D: Docs and checks

**Goal:** The docs describe the new behaviour and everything passes.
**Impacts:** Docs
**Tasks:**

- [x] Update `apps/api/CLAUDE.md`: a "Rate limiting" paragraph (limits, buckets, 429 shape, `trust proxy` and why, env vars, in-memory until item 8, test setup), `src/common/configure-app.ts`, the e2e spec name, and the 429 on the affected rows in "Endpoints".
- [x] Update `apps/web/CLAUDE.md` if it lists error handling per feature; update the root `CLAUDE.md` data-flow paragraph with one sentence: Next adds no client address, `TRUST_PROXY_HOPS` is `0` in dev and `1` behind a production proxy.
- [x] Tick item 5 in `docs/notes/backend-improvements.md` ("Done", link to this plan) and update the reCAPTCHA row to say rate limiting is in place.
- [ ] Run `npm run test:api`, `npm run test:e2e:api`, `npm run lint` and `npm run build`.

**Definition of Done:** All checks pass and the docs match the code.

## Not in scope

- Redis-backed counters shared across API instances (item 8); counters reset on restart and are per instance until then.
- A real CAPTCHA (Turnstile/reCAPTCHA); only if bots get through these limits (item 11).
- Rate limiting for the rest of the API (patients, devices, uploads), or a global default limit.
- Progressive lockout, IP allow/deny lists, or an admin unlock.
- Limiting at the edge (reverse proxy, WAF); recommended in production in addition, but not part of this repo.
- Token revocation and refresh tokens (items 6 and 8).

## Open questions

1. Are the starting numbers right (5 login/min per IP, 10 per 15 min per email)? They are env-tunable only by a multiplier, not per route.
2. Is the account-level lockout acceptable, given anyone who knows an email can block that account's login for up to 15 minutes? The alternative is an IP-only limit, which is weaker against distributed attacks.
3. What is in front of Next in production (load balancer, CDN, platform proxy), and does it append the real client address to `X-Forwarded-For`? Decision 7 assumes one such proxy and `TRUST_PROXY_HOPS=1`; confirm and test it at deploy time. Will the API also be reachable without Next (mobile app, other clients)? That would need a trusted-proxy list rather than a hop count.
4. Should a 429 on `forgot-password` and `resend-confirmation` show the message, or stay silent to keep the "same response for every address" rule? A per-IP limit does not leak account existence, so showing it is safe, but confirm.
