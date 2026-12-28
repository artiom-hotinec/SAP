# Plan: Refresh tokens and role guards

**Source:** item 6 in `docs/notes/backend-improvements.md` ("Refresh tokens and role guards, if missing"; Part 1 rows "Refresh logic" and "Guards and decorators")
**Date:** 2026-12-11
**Status:** plan only, nothing implemented yet.

## Current state (checked against the code)

Both are missing.

**Tokens**

- `AuthService.signIn` signs one JWT (`{ id, email }`, `expiresIn: '1d'` in `AuthModule`) and `CookieService.setToken` stores it in the httpOnly `access-token` cookie (24 h). There is no refresh token, no `/auth/refresh`, no server-side session record.
- The cookie sets only `httpOnly` and `maxAge`: no `sameSite`, no `secure`, no `path`.
- Tokens are stateless, so logout only clears the cookie and a stolen token stays valid for up to a day. A password reset or change does not sign other sessions out (documented as "item 8" in `apps/api/CLAUDE.md`, "Auth"; item 8 is now done with `REDIS_URL` set, see `plan-redis.md`).
- `apps/web/src/proxy.ts` redirects by **presence of the `access-token` cookie** only. `shared/api/api-instance.ts` is a bare axios instance with no 401 handling.

**Roles**

- `UserRole` exists in the schema (`PATIENT`, `PROVIDER`, `PORTAL_ADMIN`, `SUPER_ADMIN`), and `GET /user` returns it, but nothing enforces it. The JWT does not carry the role. Only `FacilitiesService.create` writes one (`PORTAL_ADMIN` for the new facility admin).
- `AuthGuard` is the only guard and every feature controller uses just `@UseGuards(AuthGuard)`. Authorization is accidental: `PatientService.getCaller` throws 403 when the user has no `Provider` row, and queries are scoped by `facilityId`.
- Real gap: `FacilitiesController` (`GET/POST/PATCH/DELETE /facilities`) and the write routes of `DeviceModelController` are open to **any signed-in user**, including a `PATIENT`.

## Decisions (change if you disagree)

### Refresh tokens

1. **Short access JWT, rotating opaque refresh token.** Access JWT lives 15 min (`ACCESS_TOKEN_TTL_MINUTES`, integer, default `15`; converted to seconds when signing). The refresh token is not a JWT: 32 random bytes as base64url, only its SHA-256 hash is stored. This reuses `generateRawToken` / `hashToken` from `src/auth/token.helper.ts`.
2. **Postgres first, not Redis.** A `RefreshToken` table (`id`, `userId`, `familyId`, `tokenHash` unique, `expiresAt`, `usedAt`, `revokedAt`, `createdAt`, `userAgent?`). Redis is item 8 in the backend list; the service sits behind one class (`RefreshTokenService`), so the store can move later without touching the controller.
3. **Rotation with reuse detection.** `POST /auth/refresh` consumes the presented token and issues a new pair in the same `familyId`. If a token that is already `usedAt` is presented, the whole family is revoked (someone replayed a stolen token) and the answer is 401. A short grace window is not added; the web client refreshes single-flight (see 9), so a legitimate double-send does not happen.
4. **Lifetime.** Refresh token 7 days, sliding through rotation, with an absolute cap per family of 30 days (`REFRESH_TOKEN_TTL_DAYS=7`, `REFRESH_FAMILY_MAX_DAYS=30`). Both go into `validateEnv` with defaults.
5. **Cookies.** Two httpOnly cookies, `sameSite: 'lax'`, `secure` when `NODE_ENV=production`:
   - `access-token`: the JWT, **but its cookie `maxAge` equals the refresh lifetime**, not the JWT lifetime. Reason: `proxy.ts` only checks that the cookie exists; if the cookie died with the 15-min JWT, every page navigation after 15 min would redirect to sign-in before the client could refresh. The JWT inside still expires in 15 min and the API validates it.
   - `refresh-token`: path `/api/auth` (the browser-visible path, because Next rewrites `/api/*`), so it is sent only to auth routes and never to normal API calls or page requests.
6. **Revocation points.** `logout` revokes the family of the presented refresh token. `reset-password` and `change-password` revoke **all** of the user's refresh families (they are already transactional). This closes the "no session revocation" limitation except for the access JWT's remaining ≤15 min, which is the accepted trade-off until item 8 adds an access-token denylist.
7. **`POST /auth/refresh`** is public (no `AuthGuard`, it reads only the refresh cookie), returns 200 with an empty body and sets both cookies; any failure (missing, unknown, expired, used, revoked) returns the same 401 and clears both cookies. It is rate limited with `AuthThrottlerGuard` (per address, the `account` bucket stays skipped), e.g. 30 per minute, documented with `@TooManyRequests()`.
8. **Role is re-read on refresh.** Each refresh loads the user (role, `emailVerifiedAt`) from the DB, so a demoted or deleted user loses access within 15 min and cannot refresh at all if deleted.
9. **Web client.** A response interceptor on `apiInstance`: on 401 from any route except `/auth/login`, `/auth/refresh`, `/auth/logout`, call `POST /auth/refresh` once (single shared promise so parallel 401s wait for the same refresh), then retry the original request once. If the refresh fails, redirect to sign-in. orval keeps generating the client; the interceptor lives in `shared/api` only.

### Role guards

10. **Role goes into the JWT** (`{ id, email, role }`) and `GetSessionInfoDto` gains `role`. With a 15-min access token the staleness is bounded (see 8), so no DB lookup per request.
11. **`@Roles(...roles)` decorator plus `RolesGuard`** in `src/auth/`. `RolesGuard` reads the metadata with `Reflector.getAllAndOverride` (method over class) and checks `req.session.role`. No metadata means the route is open to any signed-in user (so existing routes keep working). A user without a matching role gets 403. It always runs **after** `AuthGuard`: `@UseGuards(AuthGuard, RolesGuard)`. Unit-tested on its own; `AuthGuard` stays unchanged except for putting the role on the session.
12. **Proposed access matrix** (confirm before Phase C, the first two rows are the real hole today):

    | Routes                                                            | Allowed roles                             |
    | ----------------------------------------------------------------- | ----------------------------------------- |
    | `facilities` (all four)                                           | `SUPER_ADMIN`                             |
    | `device-model` `POST`, `PATCH`                                    | `SUPER_ADMIN`                             |
    | `device-model` `GET`, `device` (all), `statistics`, `providers`   | `PROVIDER`, `PORTAL_ADMIN`, `SUPER_ADMIN` |
    | `patients`, `patient-note`, `patient-message`, `patient-document` | `PROVIDER`, `PORTAL_ADMIN`                |
    | `auth/*`, `GET/PATCH /user`, change password                      | any signed-in user (no `@Roles`)          |

    `PATIENT` is not allowed on any clinical or admin route; there is no patient-facing UI or API yet. `SUPER_ADMIN` has no `Provider` row, so it is deliberately not on the patient routes (they would 403 in `getCaller` anyway); this makes the 403 explicit and consistent.

13. **"Sign out everywhere" is in scope**: `POST auth/logout-all` (Phase C) and a button (Phase D).
14. **Facility scoping stays where it is** (`facilityId` in services). Roles decide _which routes_, scoping decides _which rows_. Changing scoping is out of scope.
15. **403 shape.** `RolesGuard` throws `ForbiddenException({ type: 'forbidden-role' })`; documented with `@ApiForbiddenResponse` on the guarded controllers so orval types it.

### Existing sessions on deploy

15. Old 1-day tokens have no `role` and no refresh cookie. `AuthGuard` rejects a token without `role` (401), so those users sign in once more. The `User` table is untouched.

## Implementation Phases

### Phase A: Refresh token storage and service

**Goal:** Refresh tokens can be issued, rotated and revoked safely, with nothing wired to HTTP yet.
**Impacts:** Backend, Database
**Tasks:**

- [x] Add the `RefreshToken` model and the relation on `User` (cascade on delete); create the migration; regenerate the Prisma client.
- [x] Add `ACCESS_TOKEN_TTL_MINUTES`, `REFRESH_TOKEN_TTL_DAYS`, `REFRESH_FAMILY_MAX_DAYS` to `env.validation.ts` (with defaults; all integers >= 1; the family cap must be >= the refresh lifetime) and `.env.example`.
- [x] Tests first: `RefreshTokenService` unit tests. `issue(userId)` returns a raw token and stores only the hash; `rotate(raw)` marks the old token used and returns a new one in the same family; rotating a used token revokes the whole family and fails; expired, revoked, unknown and past-family-cap tokens fail with the same error; `revokeFamily(raw)` and `revokeAllForUser(userId, tx?)` revoke as expected; a second rotate with the old token after a successful rotate triggers reuse detection.
- [x] Add `src/auth/refresh-token.service.ts` (`issue`, `rotate`, `revokeFamily`, `revokeAllForUser`) using `token.helper.ts`; register it in `AuthModule`.

**Tests:** Unit tests above; `zz-schema.e2e-spec.ts` still passes after the migration.

**Definition of Done:** Migration applies cleanly; rotation, reuse detection and revocation are covered by tests.

### Phase B: Refresh route and cookie changes

**Goal:** Login issues a short access token plus a refresh token, and `/auth/refresh` renews the pair.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e): login sets both cookies with the expected flags and paths; the access JWT expires in 15 min (`exp - iat`); `POST /auth/refresh` with the cookie returns 200 and new cookies, and the old refresh token then fails; replaying a used token returns 401 **and** the new token of that family stops working; missing, garbage, expired and revoked tokens return 401 and clear both cookies; refresh for a deleted user returns 401; logout revokes the family; reset-password and change-password revoke all families (refresh then 401); refresh is rate limited (429 with `Retry-After`).
- [x] Extend `CookieService` with `setSession(res, { accessToken, refreshToken })` / `clearSession(res)`; add `sameSite`, `secure` (production) and the refresh cookie path. Keep `tokenKey` for the access cookie.
- [x] `AuthService.signIn` issues the refresh token and signs the access JWT with `role`; add `AuthService.refresh(rawToken)`; call `revokeAllForUser` inside the existing `resetPassword` transaction and in `UserService.changePassword`.
- [x] Add `POST auth/refresh` (200, throttled, Swagger, `@TooManyRequests()`); make `logout` read the refresh cookie and revoke its family.
- [x] Update the "Auth" section note "No session revocation yet" in `apps/api/CLAUDE.md` in Phase E, not here.

**Definition of Done:** All e2e tests above pass; existing auth, rate-limiting and password-recovery e2e suites still pass.

### Phase C: Roles decorator and guard

**Goal:** Routes can declare which roles may call them, and the facilities hole is closed.
**Impacts:** Backend
**Tasks:**

- [x] Confirm the matrix in decision 12 with the user: confirmed. Only `SUPER_ADMIN` creates facilities and device models; `PORTAL_ADMIN` reaches patient data.
- [x] Tests first: `RolesGuard` unit tests (no metadata allows, matching role allows, other role gets 403 `forbidden-role`, method metadata overrides class metadata, missing session role is denied).
- [x] Add `GetSessionInfoDto.role` (`ApiProperty` enum), `src/auth/roles.decorator.ts` (`@Roles`) and `src/auth/roles.guard.ts`; make `AuthGuard` reject a payload without `role`.
- [x] Tests first (e2e, extend each controller's spec): a `PATIENT` and a `PROVIDER` get 403 on `facilities` and `device-model` writes; `SUPER_ADMIN` gets through; `PATIENT` gets 403 on patient routes; allowed roles behave as before. Add a helper in `test/helpers` that creates a verified user with a given role (extend `verified-user.ts`).
- [x] Apply `@UseGuards(AuthGuard, RolesGuard)` and `@Roles(...)` per the matrix; add `@ApiForbiddenResponse`.
- [x] Check the seed scripts (`seed-test-provider.mjs` and friends): the test user `test@gmail.com` must keep working on the pages it uses (it is a provider); add a seeded `SUPER_ADMIN` only if the facilities UI needs one for manual checks (ask first, CLAUDE.md forbids extra dev users). Done: `seed-test-provider.mjs` now sets role `PROVIDER` (the dev row was `SUPER_ADMIN`, which is not allowed on patient routes); no extra `SUPER_ADMIN` seeded, facilities UI is not available to the test user.

- [x] Tests first, then `POST auth/logout-all` (decision 14): requires `AuthGuard`, calls `revokeAllForUser`, clears both cookies; e2e shows every other session's refresh token fails with 401.

**Definition of Done:** The matrix is enforced by tests; no existing e2e suite regresses.

### Phase D: Web client

**Goal:** Users stay signed in across the 15-min expiry without noticing, and the UI knows the role.
**Impacts:** Frontend
**Tasks:**

- [x] Regenerate the orval client from the running API (new `refresh` route, `role` on the session, 403 type); check `apps/web` builds.
- [x] Add the single-flight refresh interceptor to `shared/api/api-instance.ts` (decision 9); on failure clear the query cache and go to `ROUTES.signIn`. No retry loop: one retry per request.
- [x] Verify `proxy.ts` needs no change (the access cookie lives as long as the refresh one, decision 5). Add a short comment there saying why.
- [x] Handle 403 `forbidden-role`: a generic "no access" state instead of a broken page (no new design; reuse the existing error pattern, check `apps/web/CLAUDE.md`).
- [x] Add a "Sign out everywhere" button that calls `auth/logout-all` and lands on `ROUTES.signIn`.
- [x] Hide navigation entries the role cannot open (read the role from the session query, per FSD place it in `entities/session` or wherever the session already lives). UI hiding is cosmetic; the API is the enforcement.
- [x] Browser check with Playwright MCP as `test@gmail.com` / `123456789`: shorten `ACCESS_TOKEN_TTL_MINUTES` to a few seconds locally, confirm a page keeps working after expiry, then sign out and confirm both cookies are gone. Do not create users. Done with an invalid `access-token` cookie instead (the TTL is whole minutes): one `/auth/refresh`, every retry 200; "Sign out everywhere" cleared both cookies. The dev DB password for `test@gmail.com` is `123456789` (fixed in `CLAUDE.md`).

**Definition of Done:** An expired access token is renewed transparently; a failed refresh lands on sign-in; the web build passes.

### Phase E: Docs

**Goal:** Documentation matches the new architecture (required by the root `CLAUDE.md`).
**Impacts:** Docs
**Tasks:**

- [x] `apps/api/CLAUDE.md`: new `RefreshToken` model, `RefreshTokenService`, `roles.guard`/`@Roles`, the `POST /auth/refresh` row, the access matrix, new env vars; replace "No session revocation yet" with the real behaviour and the remaining ≤15 min access-token window.
- [x] `apps/web/CLAUDE.md`: the refresh interceptor and the cookie-lifetime reason for `proxy.ts`.
- [x] Root `CLAUDE.md` data-flow paragraph: two cookies, refresh path `/api/auth`.
- [x] `docs/notes/backend-improvements.md`: mark item 6 done with a link to this plan; keep item 8 (Redis denylist) as the follow-up.
- [x] `DRAFT.md` if it describes auth (it does not). The three READMEs that described the single cookie are updated too.

**Definition of Done:** No doc describes the old 1-day single-token flow.

## Open questions (all answered)

Answers: (1) yes, only `SUPER_ADMIN` creates facilities and devices, `PORTAL_ADMIN` reaches patient data; (2) 15 min / 7 d / 30 d is fine; (3) yes, add "sign out everywhere".

1. Is the access matrix in decision 12 right? In particular: may `PORTAL_ADMIN` create facilities or devices (currently proposed: facilities `SUPER_ADMIN` only), and should a `PORTAL_ADMIN` reach patient data?
2. Is a 15-min / 7-day / 30-day split acceptable, or should the access token be longer for clinical staff using long sessions?
3. Do you want a "sign out everywhere" button now? The backend already supports it (`revokeAllForUser`); only a route and a button are missing. Now in scope (decision 14).

## Out of scope

- Redis, access-token denylist, immediate revocation of the 15-min JWT (item 8).
- 2FA, OAuth, device/session list UI (a plain "sign out everywhere" is in scope).
- Changing facility scoping in services (decision 13).
- A patient-facing API for the `PATIENT` role.
