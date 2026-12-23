# Plan: Redis (stats cache, access-token denylist, rate-limit storage)

**Source:** item 8 in `docs/notes/backend-improvements.md` ("Redis: cache stats first, then token revocation and rate limiting"; Part 1 row "Redis and caching")
**Date:** 2026-12-21
**Status:** plan only, nothing implemented yet.

## Current state

- No Redis anywhere: not in `docker-compose.yml` (only `db` and `mailpit`), not in `.env.example`, no client package in `apps/api`.
- **Stats.** Two read paths are computed from Postgres on every request:
  - `GET /statistics` (`StatisticsService.getStatisticsByUserId`): four `count()` queries (patients, providers, facilities, devices). The result is global, not per user, despite the method name.
  - `GET /patients/:id/stats?range=last|7|30|compare` (`PatientService.getStats`): reads `therapySession` rows (plus `samples` and `events` for `last`) and builds the summary in memory. Access is checked first with `findAccessible`, so the cache must sit **after** that check. No code writes sessions yet (the seed script is the only writer), so there is no write path to invalidate from.
- **Revocation.** Refresh tokens are in Postgres (`RefreshTokenService`). `logout` revokes one family, `logout-all`, `reset-password` and change-password revoke every family of the user. The access JWT (`{ id, email, role }`, 15 min, signed in `AuthService.signAccessToken`) has no `jti`, `sid` or revocation check, so after any of those a stolen access token still works for up to `ACCESS_TOKEN_TTL_MINUTES`. `AuthGuard` only verifies the signature.
- **Rate limiting.** `@nestjs/throttler` with the default in-memory storage, on `AuthController` only, buckets `default` (IP) and `account` (email). Counters reset on restart and are not shared between API instances (`apps/api/CLAUDE.md`, "Rate limiting" > Storage). Items 5 and 7 left their 2FA attempt counters and `mfa-challenge` storage in Postgres on purpose.
- E2E specs build the app with `Test.createTestingModule({ imports: [AppModule] })` against the real dev DB, so they will need a Redis too, or a way to run without one.

## Decisions (change if you disagree)

1. **Order follows the note:** infrastructure, then stats cache, then denylist, then rate-limit storage. Each phase is shippable alone and leaves the API working.
2. **Client:** `ioredis` behind one global `RedisModule` that exposes `RedisService` (a thin wrapper: `get/set/del`, `incr`, key prefix, connection status). No `cache-manager` layer: three uses do not justify it, and the wrapper keeps the store replaceable, the same way `RefreshTokenService` hides Postgres. Check `ioredis` imports cleanly in this ESM setup before building on it; if not, stop and report.
3. **Redis is optional in dev and tests.** `REDIS_URL` is optional in `validateEnv`. Without it, `RedisService` is a no-op and every consumer falls back to its current behaviour (no cache, no denylist, in-memory throttler). This keeps `npm run test:api` and the existing e2e specs working on a machine without Redis, and the Redis-specific specs set the URL. In production, Redis is expected; `REDIS_URL` unset logs a warning at startup.
4. **Failure policy, per use:**
   - Stats cache: **fail open.** A Redis error is logged at `warn` and the request reads Postgres. A cache must never cause a 500.
   - Denylist: **fail open, loudly.** If Redis is down, the guard cannot know about revocations, so it accepts the token (as today) and logs at `error` once per outage window, not per request. The alternative, failing closed, would lock every user out whenever Redis restarts; the access token lives only 15 minutes, which is the limit we accept today anyway. Revisit if Open question 2 says otherwise.
   - Throttler storage: **fail open to in-memory.** If Redis is down, limits fall back to a per-instance counter rather than blocking logins or removing the limits.
5. **Key layout:** one prefix `REDIS_KEY_PREFIX` (default `sap:`) so several environments can share an instance. Keys: `stats:global`, `stats:patient:{patientId}:{range}`, `deny:sid:{familyId}`, `deny:user:{userId}`, and the throttler's own keys under `throttle:`.
6. **Stats cache (what and how long):**
   - `stats:global`: TTL 60 s, same value for every caller. Counts may be up to a minute stale; acceptable on a dashboard card.
   - `stats:patient:{patientId}:{range}`: TTL 60 s, **only the computed `PatientStatsDto`**, written after `findAccessible` succeeded. A caller who cannot access the patient never reaches the cache, so the cache cannot leak data across facilities. Serialize with JSON; dates come back as strings, so the DTO mapping must happen after reading, or the cache stores the already-serialized response shape.
   - Invalidation: TTL only for now. When a session-ingestion path exists, it deletes `stats:patient:{id}:*` (use a per-patient version key rather than `SCAN`). Writing that hook is out of scope today because nothing writes sessions; the plan records the rule so the future writer adds it.
   - Stampede protection is not needed at this scale; a short TTL and cheap queries are enough.
7. **Access-token denylist (what is stored):**
   - Add a `sid` claim (the refresh family id) to the access JWT, so one logout can invalidate that session's access token. `AuthService.signAccessToken` takes the family id; sign-in, 2FA login and refresh all already know it.
   - `logout`: set `deny:sid:{familyId}` with TTL = `ACCESS_TOKEN_TTL_MINUTES`.
   - `logout-all`, `reset-password`, change-password: set `deny:user:{userId}` = current time in seconds, TTL = `ACCESS_TOKEN_TTL_MINUTES`. The guard rejects a token whose `iat` is `<=` that value. After one TTL every token issued before the revocation has expired anyway, so the key expires with no cleanup.
   - `AuthGuard`, after signature verification, does one `MGET` of both keys. A token without `sid` (issued before deploy) is checked only against the user marker; those tokens expire within 15 minutes of deploy, so no migration is needed.
   - Same-second edge: `iat` has 1 s resolution, so a token issued in the same second as the revocation is rejected once and the web client's refresh-on-401 gets a new one. Acceptable; noted so nobody "fixes" it with a looser comparison.
   - Role changes and account deletion are already re-checked on refresh; they are not added to the denylist here.
8. **Rate-limit storage:** use a Redis storage for `@nestjs/throttler` (the `@nest-lab/throttler-storage-redis` package or a small `ThrottlerStorage` implementation over `RedisService`; pick whichever supports NestJS 12 and ESM, and write a small one if neither does). Limits, buckets, trackers, 429 shape and env vars from `plan-auth-rate-limiting.md` do not change. Only the storage provider in `AuthModule`'s `ThrottlerModule.forRootAsync` changes.
9. **Not moved to Redis:** refresh tokens stay in Postgres (they need the family and replay logic, and a Redis restart must not sign everyone out), and the 2FA attempt counters and `mfa-challenge` state from `plan-totp-2fa.md` stay as they are. Both are listed under "Possible follow-ups".
10. **Local and prod setup:** add a `redis` service (`redis:7-alpine`, persistence off, since everything stored is rebuildable or short-lived) to `docker-compose.yml` with a healthcheck and `REDIS_PORT` (default `6379`; use `6380` on the host side if that collides, set in `.env`). Production credentials and TLS come from `REDIS_URL` (`rediss://...`).

## Implementation Phases

### Phase A: Redis infrastructure

**Goal:** The API can talk to Redis when configured and behaves exactly as before when not.
**Impacts:** Backend, Config, Docker
**Tasks:**

- [x] Add a `redis` service to `docker-compose.yml` (image, port from `REDIS_PORT`, healthcheck with `redis-cli ping`), and `REDIS_PORT` plus a commented `REDIS_URL` line to `.env.example`.
- [x] `npm i ioredis -w api` (verify ESM import and NestJS 12 compatibility; if it fails, stop and report). **Result (2026-12-21):** `ioredis` 6.2.0 installed, no peer conflicts. Under Node ESM, `nodenext` and Vitest, `import { Redis } from 'ioredis'` works; use that named import.
- [x] Tests first: `validateEnv` accepts a missing `REDIS_URL`, accepts `redis://` and `rediss://` URLs, rejects other values, defaults `REDIS_KEY_PREFIX` to `sap:`.
- [x] Tests first: `RedisService` with no URL is a no-op (`get` returns `null`, `set` does nothing, `isEnabled()` is false); with a URL, a Redis error is swallowed and logged, never thrown (use a fake client).
- [x] `src/redis/redis.module.ts` (global) and `redis.service.ts`: lazy connect, `retryStrategy` with a cap, `enableOfflineQueue: false` so a dead Redis fails fast instead of queueing commands, clean `quit()` in `onModuleDestroy`, key prefix applied in one place.
- [x] Warn once at startup when `NODE_ENV=production` and `REDIS_URL` is unset.
- [x] Run the existing unit and e2e suites unchanged (no `REDIS_URL`): all pass.

**Tests:** Env validation and `RedisService` unit tests as above; existing suites unchanged.

**Definition of Done:** `docker compose up -d redis` works, the API starts with and without `REDIS_URL`, and a Redis outage never throws out of `RedisService`.

### Phase B: Cache the stats

**Goal:** Repeated stats requests inside the TTL do not hit Postgres, with no change to what callers see or who may see it.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (unit, fake `RedisService`): `getStatisticsByUserId` returns the cached value and skips the four counts on a hit, queries and stores on a miss, still returns the right data when Redis is disabled or throws.
- [x] Tests first (e2e, with `REDIS_URL` set): second `GET /statistics` is served from cache (check via a Prisma query spy or by changing a count between calls and seeing the old value inside the TTL); `GET /patients/:id/stats` for each range is cached per patient and per range; a caller from another facility still gets 404 and never a cached body; 401 without a cookie is unchanged.
- [x] Add a small `cached(key, ttlSeconds, loader)` helper on `RedisService` (read, on miss call the loader, store, return; errors fall through to the loader) and use it in `StatisticsService`.
- [x] Use it in `PatientService.getStats` **after** `findAccessible`, with the key from decision 6. Make sure the stored value is the final DTO shape so a hit and a miss return identical JSON.
- [x] Env: `STATS_CACHE_TTL_SECONDS` (default `60`, `0` turns the cache off). Document in `.env.example`.
- [x] Seed check: after `seed-kam-sessions.mjs`, the stats card shows new data within the TTL (document that a manual reseed needs up to 60 s or a `redis-cli DEL`).
- [x] Browser check as `test@gmail.com` per `CLAUDE.md`: dashboard counts and the patient KAM card load, switch tabs, reload; console clean.

**Tests:** Unit and e2e cases above plus the full existing suites.

**Definition of Done:** Cache hits skip the DB, the response bodies are byte-identical to uncached ones, other facilities cannot read cached stats, and everything still works with Redis off.

### Phase C: Access-token denylist

**Goal:** Logout, logout-all and password changes end the session immediately, not 15 minutes later.
**Impacts:** Backend, Docs
**Tasks:**

- [ ] Tests first (unit): `signAccessToken` includes `sid`; the guard rejects a token whose `sid` is denied, rejects a token with `iat <=` the user marker, accepts a newer token for the same user, accepts a token with no `sid` when only the `sid` key exists, and accepts everything when Redis is disabled or throws (decision 4).
- [ ] Tests first (e2e, with `REDIS_URL`): after `POST /auth/logout`, the old access cookie gets 401 on a guarded route while a second session of the same user (another family) still works; after `logout-all`, both fail; after `reset-password` and after change-password, the old access cookie fails; signing in again afterwards works; the web refresh flow (`POST /auth/refresh` with the new refresh cookie) still issues a working token.
- [ ] Add `sid` to the JWT in sign-in, 2FA login and refresh (`AuthService`); thread the family id from `RefreshTokenService` where it is not returned yet. Update the `GetSessionInfoDto` type and the session decorator if it validates the shape.
- [ ] Add `AccessTokenDenylistService` (in `src/auth/`, using `RedisService`): `revokeSession(familyId)`, `revokeUser(userId)`, `isRevoked({ sid, userId, iat })` with one `MGET`.
- [ ] Call it from `signOut` (family), `signOutAll`, and the reset-password and change-password transactions (after commit, so a rolled-back change does not log anyone out).
- [ ] `AuthGuard` checks the denylist after the signature check; an error from Redis is logged once per outage window and the request continues.
- [ ] Check that `GET /auth/session` and `proxy.ts` behave: a revoked token makes `session` return 401, and the web client's refresh-on-401 then fails cleanly to the sign-in page after logout.
- [ ] Browser check: sign in as `test@gmail.com`, copy the access cookie value, sign out, replay the old cookie with `curl` against a guarded route and expect 401 (instead of 200 for up to 15 minutes). Console clean.

**Tests:** Unit and e2e cases above plus the full existing suites (the `refresh-token` and `auth` specs are the ones to watch).

**Definition of Done:** An access token is rejected immediately after its session or account is revoked; unrevoked sessions and Redis-off mode are unaffected; the "up to 15 minutes" limitation is gone from the docs.

### Phase D: Rate-limit storage in Redis

**Goal:** Auth rate limits are shared by every API instance and survive a restart.
**Impacts:** Backend
**Tasks:**

- [ ] Tests first (e2e, with `REDIS_URL`): the existing `rate-limiting.e2e-spec.ts` cases pass against Redis storage; counters persist across a `TestingModule` re-creation (simulated restart) within the window; two app instances built in one test share one counter; keys carry the prefix and expire with the window.
- [ ] Tests first: with Redis disabled, or Redis throwing mid-request, the throttler falls back to the in-memory counters and the request is neither rejected nor unlimited.
- [ ] Pick the storage (decision 8) and wire it in `AuthModule`'s `ThrottlerModule.forRootAsync` only when `RedisService.isEnabled()`; otherwise keep the in-memory storage.
- [ ] A storage wrapper that catches Redis errors and delegates to an in-memory fallback, logging once per outage window.
- [ ] Reset the Redis keys (by prefix) between rate-limit e2e specs so runs do not influence each other.
- [ ] Verify with the real stack: exceed the login limit through Next, restart the API, and see the next attempt still gets 429 inside the window.

**Tests:** The existing `rate-limiting.e2e-spec.ts` against both storages, plus the new cases.

**Definition of Done:** Limits hold across restarts and across instances when `REDIS_URL` is set, and are unchanged when it is not.

### Phase E: Docs and checks

**Goal:** The docs describe the new behaviour and everything passes.
**Impacts:** Docs
**Tasks:**

- [ ] `apps/api/CLAUDE.md`: a "Redis" section (module, `RedisService`, no-op without `REDIS_URL`, failure policy per use, key layout), the stats cache and its TTL, the `sid` claim and denylist (replace the "access JWT is stateless, up to 15 min" limitation in the Session revocation paragraph), the Redis note in "Rate limiting" > Storage and in the Refresh tokens paragraph ("stays behind `RefreshTokenService`"), new env vars, and the e2e setup with and without Redis.
- [ ] Root `CLAUDE.md`: add `docker compose up -d redis` to Commands and one sentence on the optional `REDIS_URL`; `apps/web/CLAUDE.md` only if the data-flow text mentions the 15-min window; `DRAFT.md` if it describes caching or sessions.
- [ ] Update the stale notes in `docs/plans/plan-auth-rate-limiting.md`, `plan-refresh-tokens-role-guards.md` and `plan-totp-2fa.md` only where they say "until item 8" in a way that is now untrue (one line each, no rewrites).
- [ ] Tick item 8 in `docs/notes/backend-improvements.md` ("Done", link to this plan), and update the Part 1 Redis row and the item 6 and 5 sentences that mention item 8.
- [ ] Run `npm run test:api`, `npm run test:e2e:api` (once without `REDIS_URL`, once with), `npm run lint` and `npm run build`.

**Definition of Done:** All checks pass in both modes and the docs match the code.

## Not in scope

- Moving refresh tokens, 2FA attempt counters, `mfa-challenge` state or email/password-reset tokens to Redis (see Possible follow-ups).
- BullMQ and a mail queue (Part 1 "OTP, email, SMS"; sending directly is fine).
- Cache invalidation on session ingestion: there is no writer yet; the rule in decision 6 is for whoever adds one.
- Caching other reads (patient lists, devices, facilities) or HTTP-level caching (`Cache-Control`, `ETag`).
- Redis Cluster, Sentinel, TLS setup and secrets handling for a real deployment; `REDIS_URL` is the only interface.
- Health checks and metrics for Redis: item 9 (`@nestjs/terminus` can add a Redis indicator there).
- Pub/Sub, Redis-backed sessions, or websockets.

## Possible follow-ups

- Redis-backed refresh token store, if Postgres load from refreshes ever matters.
- Moving 2FA attempt counters and the `mfa-challenge` to Redis with native TTLs.
- A Redis indicator in the item 9 health endpoint and `redis-cli`/command metrics in Prometheus.

## Open questions

1. Is a 60 s TTL for stats right, or should the dashboard counts live longer (for example 5 minutes) since they change rarely?
2. Fail open on the denylist (decision 4) means a Redis outage briefly restores the old 15-minute window. For patient data, would you rather fail closed (401 for everyone while Redis is down)? It is stricter but turns a cache outage into a full outage.
3. Is `REDIS_URL` optional in production too (warn only), or should the API refuse to start without it when `NODE_ENV=production`?
4. Where does Redis run in production (managed service, container next to the API)? This decides TLS, auth and whether `redis://` is enough.
5. Is Docker's `redis:7-alpine` acceptable for local dev, or is there a preferred image (Valkey)?
