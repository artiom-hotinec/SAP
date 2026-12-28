# Plan: Password recovery

**Source:** item 4 in `docs/notes/backend-improvements.md` (Part 3: "Password recovery")
**Date:** 2026-12-08
**Status:** plan only, nothing implemented yet.

## Current state

- Mail infrastructure and email confirmation are done (`docs/plans/plan-mail-email-confirmation.md`): `MailService`, the `confirm-email` template, `EmailVerificationService` (token pattern: 32 random bytes, SHA-256 hash stored, single use, 60 s resend cooldown), the fake mail helper for e2e, Mailpit in dev.
- There is no way to change a forgotten password. `PasswordService` has `getSalt`, `getHash` and `verifyPassword` (pbkdf2).
- `User` still has the unused `resetToken` (unique) / `resetTokenExpiresAt` columns. Only `FacilitiesService.create` writes them: the new facility admin gets a random throwaway password plus a 7-day `resetToken` that nothing reads (see "Facility admin" in `apps/api/CLAUDE.md`; `facilities.e2e-spec.ts` asserts it). The token is stored in plain text.
- `signUp` validates `password.length < 8` inline in `AuthService`; there is no shared password rule.
- Access tokens are stateless JWTs with no revocation (item 8 adds that, with `REDIS_URL` set: see `plan-redis.md`), so a password change cannot sign out other sessions' access tokens without it.
- `apps/web` has `sign-in` and `confirm-email` pages and a `features/auth/{sign-in,sign-out,confirm-email}` set of slices. `src/proxy.ts` has `PUBLIC_PATHS` (for pages reachable signed in or out) and `AUTH_PATHS` (signed-out only).
- No rate limiting yet (item 5). Until then the forgot route is protected only by a per-user cooldown, as resend-confirmation is.

## Decisions (change if you disagree)

1. Same token pattern as email confirmation, in a new `PasswordResetToken` table (`userId`, `tokenHash` unique, `expiresAt`, `usedAt`, `createdAt`). Raw token is 32 random bytes as base64url, only the SHA-256 hash is stored. A new token invalidates older unused ones for that user.
2. Lifetime is 1 hour, single use. Shorter than the 24 h confirmation link because it grants account access.
3. Leave `User.resetToken` / `resetTokenExpiresAt` alone. They belong to the facility-admin invite idea, store the token in plain text, and would need their own migration of `FacilitiesService` and its e2e test. A later "set password" invite flow can issue a `PasswordResetToken` instead and then the old columns can be dropped. Not in this branch.
4. `POST /auth/forgot-password` (body `{ email }`, `@IsEmail`) always returns 200 with an empty body, whether or not the address exists. It sends only for an existing user. Per-user cooldown of 60 s (no new token if one was issued in that window), same as resend-confirmation.
5. For an existing user the mail send is not awaited in the request path (errors are caught and logged), so response time does not reveal whether the address is registered. A failed send is logged with the request ID, never with the address or token.
6. `POST /auth/reset-password` (body `{ token, password }`). Invalid, expired and used tokens all return the same 400 `{ type: 'invalid-token' }`, matching confirm-email. A too-short password returns 400 `password-too-short` (existing type). The password rule (min 8) moves into one helper used by sign-up and reset, so they cannot drift.
7. Reset runs in one transaction: consume the token, write the new `salt` and `passwordHash`, and invalidate every other unused reset token of that user. It does not sign the user in; the web page sends them to sign-in.
8. Receiving the mail proves control of the address, so a successful reset also sets `emailVerifiedAt` if it is null. Otherwise an unconfirmed user who resets would still hit 403 `email-not-verified` with no way out except resend.
9. Existing sessions are not revoked (stateless JWT). The limitation is documented and picked up by item 8 (token revocation, done with `REDIS_URL` set; see `plan-redis.md`). Sending a "your password was changed" notification mail is included, since it is cheap and is the only signal to the owner if someone else resets.
10. The link is `${WEB_URL}/reset-password?token=...`, handled by `apps/web`, which calls the API through the `/api/*` rewrite. The token is in the query string, so the page sets `Referrer-Policy: no-referrer` (the layout may already do it; check) and removes the token from the URL after reading it.
11. Both new routes are public (no `AuthGuard`); add them to the list in `apps/api/CLAUDE.md`.

## Implementation Phases

### Phase A: Schema, password rule and token service

**Goal:** Reset tokens can be issued and consumed safely, and the password rule lives in one place.
**Impacts:** Backend, Database
**Tasks:**

- [x] Add the `PasswordResetToken` model and the relation on `User`; create the migration; regenerate the Prisma client.
- [x] Tests first: `PasswordResetService` unit tests. `issue` returns a raw token and stores only its hash; `consume` succeeds once and returns the user id; expired, used and unknown tokens fail with the same `invalid-token` error; issuing again invalidates earlier unused tokens; `lastIssuedAt` returns the newest `createdAt`.
- [x] Add `src/auth/password-reset.service.ts` with `issue(userId)`, `consume(rawToken)` and `lastIssuedAt(userId)`. Share `hashToken` and the token constants with `EmailVerificationService` (small `token.helper.ts`) instead of copying them.
- [x] Tests first: a password-rule helper (`assertValidPassword`) throws `password-too-short` under 8 characters and `password-not-a-string` for a non-string. Move the inline checks from `AuthService.signUp` into it (also fixes the string check running after `.length`).

**Tests:** Unit tests above; `zz-schema.e2e-spec.ts` still passes after the migration.

**Definition of Done:** Migration applies cleanly; token behaviour and the password rule are covered by tests; sign-up behaves as before.

### Phase B: Mail templates

**Goal:** The two mails exist and are escaped correctly.
**Impacts:** Backend
**Tasks:**

- [x] Tests first: each template returns `subject`, `text` and `html`; the link is HTML-escaped; the text body contains the link and the 1-hour validity.
- [x] Add `src/mail/templates/reset-password.ts` (link, expires in 1 hour, "ignore this mail if you did not ask") and `src/mail/templates/password-changed.ts` (no link, "if this was not you, reset your password again and contact support").

**Definition of Done:** Template tests pass.

### Phase C: Forgot and reset routes

**Goal:** A user can request a link and set a new password with it.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e, fake mail): forgot for a known user sends exactly one mail with a working link and returns 200; forgot for an unknown email returns the identical 200 and sends nothing; a second forgot inside the cooldown sends nothing; reset with the token from the mail returns 200, the old password stops working and the new one signs in; reusing the token, an expired token and a garbage token return 400 `invalid-token`; a short password returns 400 `password-too-short` and does **not** burn the token; a newer token invalidates the older one; reset on an unconfirmed user sets `emailVerifiedAt` and login then works; a "password changed" mail is sent after reset; neither mail body nor logs contain anything but the link token.
- [x] Add `AuthService.requestPasswordReset(email)` and `AuthService.resetPassword(token, password)` (validate the password first, then consume the token and update the user in one transaction; send the notice mail afterwards).
- [x] Add `POST auth/forgot-password` and `POST auth/reset-password` with DTOs (`@IsEmail`, `@IsString`) and Swagger decorators; both `@HttpCode(200)`.
- [x] Check the global `PrismaExceptionFilter` and request logging do not print the body of these routes (the access log should hold method, path and status only; the token is in the body, not the URL, for the API calls).
- [x] Regenerate the web API client (orval) from the running API; check that `apps/web` still builds.

**Tests:** The e2e cases above plus the full existing suites.

**Definition of Done:** The whole flow works against Mailpit, and no route reveals whether an address is registered.

### Phase D: Web pages

**Goal:** The user can request and complete a reset in the browser.
**Impacts:** Frontend
**Tasks:**

- [x] Add `ROUTES.forgotPassword` and `ROUTES.resetPassword` in `shared/config`; add both pages under `apps/web/src/app/`.
- [x] Add `features/auth/forgot-password` (email form; always shows the same "if an account exists, we sent a link" message) and `features/auth/reset-password` (new password and confirm fields, client-side min 8 check, shows an invalid/expired message with a link back to the forgot form, success state with a link to sign in). Follow FSD in `apps/web/CLAUDE.md`; reuse the existing UI-kit inputs and button from `shared/ui`.
- [x] Add a "Forgot password?" link to the sign-in form.
- [x] `src/proxy.ts`: `forgotPassword` is signed-out only (`AUTH_PATHS`); `resetPassword` is in `PUBLIC_PATHS` since the link may be opened with any cookie state.
- [x] Remove the token from the address bar after reading it; confirm the referrer policy.
- [x] Check it in the browser with Mailpit, signing in as `test@gmail.com` / `1234` per `CLAUDE.md`. Do not create extra users. To exercise a real reset without a new user, reset `test@gmail.com` through the flow to a temporary password of 8+ characters (`1234` is below the new minimum), then change it back to `1234` with `PATCH /user`, and use the fake-mail e2e for everything else.

**Definition of Done:** Clicking the link in a Mailpit message lets the user set a password and sign in; an expired or reused link shows the invalid message.

### Phase E: Docs and checks

**Goal:** The docs describe the new behaviour and everything passes.
**Impacts:** Docs
**Tasks:**

- [x] Update `apps/api/CLAUDE.md`: the two routes in "Endpoints" (and the public-route sentence), a "Password recovery" paragraph (1 h lifetime, hash only, cooldown, notice mail, no session revocation until item 8), `src/auth/` additions, e2e spec name; and say in "Facility admin" that `resetToken` is still unused and separate.
- [x] Update `apps/web/CLAUDE.md` for the new slices and routes if it lists them; update `docs/db-entities.md` if it lists `User`/token tables.
- [x] Tick item 4 in `docs/notes/backend-improvements.md` ("Done", link to this plan).
- [x] Run `npm run test:api`, `npm run test:e2e:api`, `npm run lint` and `npm run build`.

**Definition of Done:** All checks pass and the docs match the code.

## Not in scope

- Rate limiting on the auth routes (item 5); only the 60 s per-user cooldown is here.
- Revoking existing sessions or refresh tokens on reset (items 6 and 8).
- A "set your password" invite flow for facility admins, and dropping `resetToken` / `resetTokenExpiresAt` (decision 3).
- Changing the password while signed in (needs the current password; a separate small feature).
- Stronger password rules (complexity, breach lists) and upgrading the pbkdf2 iteration count (1000 is low, but changing it needs a rehash-on-login plan of its own).
- 2FA interaction: when TOTP lands (item 7), reset must not bypass the second factor.

## Open questions

1. Is a 1-hour link lifetime right?
2. Should a reset also confirm the email (decision 8), or should unconfirmed users be told to confirm first?
3. Is the "password changed" notice mail wanted now, or only after sessions can be revoked?
4. Should facility admins (who have a throwaway password and no way to sign in today) be able to use this flow to get access? With the current design they can, once their email is real, which makes it a de facto invite. Is that acceptable until a proper invite flow exists?
