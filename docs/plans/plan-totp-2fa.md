# Plan: TOTP 2FA with recovery codes

**Source:** item 7 in `docs/notes/backend-improvements.md` ("TOTP 2FA with recovery codes"; Part 3 row "2FA")
**Date:** 2026-12-15
**Status:** plan only, nothing implemented yet.

## Current state (checked against the code)

2FA does not exist. What it builds on:

- `AuthService.signIn` checks the password and `emailVerifiedAt`, then issues the access JWT (`{ id, email, role }`, 15 min) and a rotating refresh token. `POST /auth/login` returns an empty 200 and `CookieService.setSession` sets the `access-token` and `refresh-token` cookies. There is no step between "password correct" and "session issued".
- `src/auth/tokens/token.helper.ts` has `generateRawToken` / `hashToken` (32 random bytes, SHA-256), already used by the email, reset and refresh tokens.
- `RefreshTokenService.revokeAllForUser(userId, tx?)` exists; `reset-password`, `change-password` and `logout-all` already use it.
- Rate limiting: `AuthThrottlerGuard` with a per-address `default` bucket and a per-email `account` bucket (the controller skips `account` except on login). Counters are in memory (in Redis with `REDIS_URL` set, item 8).
- Mail: `MailService` plus templates in `src/mail/templates/` (`password-changed.ts` is the model for "security notice" mails). Mailpit is the dev catcher.
- `User` has no 2FA columns. Passwords are PBKDF2 (`PasswordService`); that is unrelated to this item and stays as is.
- Web: sign-in lives in `apps/web/src/features/auth/sign-in/` (`useSignIn` mutation, form, `isInvalidCredentials` / `isEmailNotVerified` error helpers). The "Sign out everywhere" button is in `features/auth/sign-out-all/`; the 2FA settings UI goes next to it.
- Dependencies: neither `otplib` nor a QR library is installed.

## Decisions (change if you disagree)

### Algorithm and secret handling

1. **Standard TOTP (RFC 6238):** SHA-1, 6 digits, 30 s step, 160-bit secret, so any authenticator app works (Google Authenticator, 1Password, Authy). Library: `otplib`. Verification window of ±1 step (clock drift), no more.
2. **Replay protection.** Store the last accepted time step (`lastUsedStep`) and reject a code whose step is `<=` it. A code observed over a shoulder or in a log cannot be used twice. The update is a conditional `updateMany` (`where lastUsedStep < step`), so two parallel requests with the same code cannot both pass.
3. **Secret encrypted at rest.** A leaked database dump must not hand out working TOTP seeds. AES-256-GCM with a key from the new env var `TOTP_ENCRYPTION_KEY` (32 bytes, base64). Stored as `iv.tag.ciphertext` in one string. The key is required (no default) and validated at startup; a missing or wrong-length key stops the API, like `JWT_SECRET`. Key rotation is out of scope, but the stored format carries a version prefix (`v1:`) so it can be added.
4. **Setup is two steps.** `setup` generates a secret and stores it **unconfirmed**; `enable` verifies a first code and only then turns 2FA on. An abandoned setup does nothing. Calling `setup` again replaces an unconfirmed secret; it is refused (409) when 2FA is already on.
5. **QR code is rendered on the server** (`qrcode` package, PNG data URL in the setup response, plus the raw `otpauth://` URI and the base32 secret for manual entry). This keeps the secret out of a third-party web dependency and needs no new web package. Issuer name: `TOTP_ISSUER`, default `SAP`.

### Recovery codes

6. **10 single-use codes** per user, generated on `enable` and shown **once**. Format `xxxxx-xxxxx` from an unambiguous base32 alphabet (about 50 bits each), so they are easy to type from paper. Only the SHA-256 hash is stored (`hashToken`); at that entropy and with the attempt cap below, a fast hash is acceptable.
7. **Use:** the second login step accepts either a TOTP code or a recovery code. A used recovery code is marked `usedAt` atomically (conditional update). Using one sends a "recovery code used, N left" security mail. Regenerating replaces all codes (old ones become invalid) and requires a valid TOTP code plus the password.
8. **No self-service escape hatch beyond recovery codes.** Password reset does **not** disable 2FA (otherwise mail access alone beats 2FA). A user who lost the device and all codes needs an admin; a `SUPER_ADMIN` "reset 2FA" route is out of scope here (see Open questions).

### Login flow

9. **`POST /auth/login` becomes two-state.** Password wrong or email unverified: unchanged errors. Password right and 2FA **off**: unchanged, cookies set, body `{ twoFactorRequired: false }`. Password right and 2FA **on**: **no session cookies**; the API creates a challenge, sets the `mfa-challenge` cookie and answers 200 `{ twoFactorRequired: true }`. This changes the login response type from empty to a small DTO, so the orval client is regenerated (Phase D). The second state is reachable only after a correct password, so it leaks nothing to someone without it.
10. **Challenge = opaque DB row**, not a JWT, so attempts can be counted: `TwoFactorChallenge` (`id`, `userId`, `tokenHash` unique, `expiresAt` 5 min, `attempts`, `usedAt`, `createdAt`). Cookie `mfa-challenge`: httpOnly, `sameSite: 'lax'`, `secure` in production, path `/api/auth` (same reasoning as the refresh cookie: only auth routes see it), `maxAge` 5 min. A new login for the same user deletes older open challenges.
11. **`POST /auth/2fa/login`** `{ code }` (TOTP or recovery code): reads the challenge cookie, loads the user, verifies, then does exactly what `signIn` does today (access JWT with `role`, new refresh family) and clears the challenge cookie. Every failure path returns the same 401 `{ type: 'invalid-2fa-code' }` for a wrong code and 401 for a missing, expired or used challenge. **5 wrong attempts burn the challenge** (the user must enter the password again). Also throttled per address (10/min) and per account (the challenge's user, not a body field).
12. **Refresh is untouched.** A refresh token only exists after the second factor passed, so `/auth/refresh` needs no 2FA logic. The access JWT does not get an `amr` claim in this item.
13. **2FA on/off never changes the role guard**; it is purely a login step. (Enforcing 2FA for clinical roles is an open question, not part of this plan.)

### Management routes (all behind `AuthGuard`)

14. Routes, all under `/auth/2fa`:

    | Route                 | Body                 | Result                                                                                |
    | --------------------- | -------------------- | ------------------------------------------------------------------------------------- |
    | `POST setup`          | `{ password }`       | `{ otpauthUri, secret, qrDataUrl }`; 409 if already enabled                           |
    | `POST enable`         | `{ code }`           | `{ recoveryCodes: string[] }` (shown once)                                            |
    | `POST disable`        | `{ password, code }` | 200; deletes the secret and all recovery codes; accepts a recovery code as `code` too |
    | `POST recovery-codes` | `{ password, code }` | `{ recoveryCodes: string[] }`; replaces the old set                                   |
    | `POST login` (public) | `{ code }`           | decision 11                                                                           |

    Sensitive actions re-ask for the **password** (and the code where one exists), so a hijacked session alone cannot turn 2FA off. Wrong password or code on these routes returns 401 and is throttled per user (5 per minute) via the existing throttler with a user-id tracker.

15. **Status.** `GET /user` gains `twoFactorEnabled: boolean` (and `recoveryCodesLeft: number` only while enabled), so the settings page needs no extra route.
16. **Side effects.** Enabling or disabling sends a security mail (`two-factor-enabled.ts`, `two-factor-disabled.ts`, same pattern and failure handling as `password-changed`: log a generic warning, never the address). Disabling and regenerating also call `revokeAllForUser` **except for the current session's family**; if that is awkward with the current service API, revoke all and let the user sign in again (decide in Phase B, document the choice).
    **Decided in Phase B:** keep the current session, revoke the others. `RefreshTokenService.revokeOthers(userId, refreshCookie)` revokes every family of the user except the one of the `refresh-token` cookie; a missing, unknown or foreign cookie fails closed to revoke-all. It runs after `disable` and `recovery-codes` succeed (not on `setup` / `enable`, and not when the password or code is refused).

### Existing users on deploy

17. The migration only adds tables; nobody has 2FA until they enable it, so no one is locked out and old sessions keep working.

## Implementation Phases

### Phase A: Storage, crypto and TOTP service

**Goal:** Secrets, codes and challenges can be created and verified safely, with nothing wired to HTTP yet.
**Impacts:** Backend, Database
**Tasks:**

- [x] Install `otplib` and `qrcode` (+ `@types/qrcode`) in `apps/api`.
- [x] Add models and the migration; regenerate the Prisma client:
  - `UserTotp` (`userId` unique, FK cascade, `secretEnc`, `confirmedAt?`, `lastUsedStep?`, `createdAt`);
  - `RecoveryCode` (`id`, `userId` FK cascade, `codeHash` unique, `usedAt?`, `createdAt`, index on `userId`);
  - `TwoFactorChallenge` (decision 10, index on `userId`).
- [x] Add `TOTP_ENCRYPTION_KEY` (required, base64 decoding to exactly 32 bytes) and `TOTP_ISSUER` (default `SAP`) to `env.validation.ts` and `.env.example`; extend `env.validation.spec.ts` (missing key, wrong length, valid key). Add a fixed test key wherever the e2e env is set up.
- [x] Tests first, then `src/auth/tokens/secret-box.ts` (`encrypt` / `decrypt`, AES-256-GCM, `v1:` prefix): round trip, different ciphertext for the same input (random IV), tampered ciphertext or tag throws, wrong key throws.
- [x] Tests first, then `src/two-factor/two-factor.service.ts` (module `TwoFactorModule`, sibling of `refresh-token/`):
  - `beginSetup(userId)` stores an unconfirmed secret and returns URI, secret, QR data URL; refuses when already confirmed;
  - `confirm(userId, code)` enables, returns 10 recovery codes (hashes stored);
  - `verifyCode(userId, code)`: accepts the current and adjacent step, rejects others, rejects a replayed step (also under two parallel calls), accepts a recovery code once and never twice, returns which kind was used;
  - `disable(userId)`, `regenerateRecoveryCodes(userId)`, `status(userId)`;
  - challenge helpers: `createChallenge(userId)` (replaces open ones), `consumeChallenge(raw)` / `recordFailure(raw)` (5-attempt cap, expiry, single use).
- [x] Recovery code generator + formatter/normalizer (case-insensitive, ignores dashes and spaces) with unit tests.

**Tests:** unit tests above; `zz-schema.e2e-spec.ts` still passes after the migration.

**Definition of Done:** Migration applies cleanly; encryption, replay protection, recovery-code single use and the attempt cap are covered by tests.

### Phase B: Management routes

**Goal:** A signed-in user can enable, disable and re-key 2FA.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e, `test/two-factor.e2e-spec.ts`; generate valid codes with `otplib` from the secret the setup response returns): setup returns URI/secret/QR; enable with a wrong code fails and leaves 2FA off; enable with a right code returns 10 distinct codes in the expected format; setup again after enabling is 409; disable needs the right password **and** a valid code (recovery code accepted, then consumed); regenerate invalidates the old codes; all routes need `AuthGuard` (401 without a session); wrong password/code is throttled (429 with `Retry-After`).
- [x] DTOs with Swagger (`@ApiOkResponse`, `@ApiUnauthorizedResponse`, `@ApiConflictResponse`, `@TooManyRequests()`) in `src/two-factor/dto.ts`; controller `TwoFactorController` at `auth/2fa` (or routes in `AuthController` if the throttler setup there is simpler; keep the files small either way).
- [x] Per-user throttle tracker for the sensitive routes (extend `account-tracker.ts` or add `user-tracker.ts`; unit test it).
- [x] Mail templates `two-factor-enabled.ts` / `two-factor-disabled.ts` (+ spec like `password-changed.spec.ts`) and a `TwoFactorNotifier` wrapper that swallows and logs mail failures generically.
- [x] Add `twoFactorEnabled` / `recoveryCodesLeft` to the `GET /user` DTO and service; extend `user.e2e-spec.ts`.
- [x] Decide and implement the session handling from decision 16; note the choice in this plan.

**Definition of Done:** All e2e tests above pass; existing auth, user and rate-limiting suites still pass.

### Phase C: Two-step login

**Goal:** Login with 2FA on requires the second factor and issues no session before it.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e, extend `auth.e2e-spec.ts` and the new spec): 2FA off, login unchanged apart from `{ twoFactorRequired: false }` and both session cookies; 2FA on, login returns `{ twoFactorRequired: true }`, sets **only** `mfa-challenge` (flags, path, 5-min `maxAge`) and no `access-token`/`refresh-token`; `GET /auth/session` is 401 at that point; `2fa/login` with a valid TOTP sets both session cookies and clears the challenge; valid recovery code works once and sends the notice mail; wrong code is 401 `invalid-2fa-code` and does not sign in; 5 wrong codes burn the challenge (a correct code afterwards still fails); expired, missing, reused and foreign challenges are 401; the same TOTP code cannot be used for two logins; a second `login` invalidates the first challenge; unverified email and wrong password behave exactly as before and never create a challenge.
- [x] Add `CookieService.setChallenge` / `clearChallenge` and a `challengeKey` constant; `clearSession` should also clear the challenge cookie.
- [x] Split `AuthService.signIn` into "check credentials" and "issue session"; `signIn` returns `{ twoFactorRequired: true }` after creating the challenge when `UserTotp.confirmedAt` is set; add `AuthService.completeTwoFactorLogin(rawChallenge, code)` that calls the shared "issue session" path.
- [x] `POST auth/2fa/login` (public, throttled, `@TooManyRequests()`), and `SignInResponseDto { twoFactorRequired: boolean }` on `POST /auth/login` (`@ApiOkResponse({ type })`).
- [x] Confirm `reset-password` does not clear 2FA and that the login after a reset still asks for the code (test).

**Definition of Done:** All e2e tests above pass; the whole e2e suite is green.

### Phase D: Web client

**Goal:** Users can turn 2FA on from settings and sign in with it.
**Impacts:** Frontend
**Tasks:**

- [x] Regenerate the orval client from the running API (new login response type, `auth/2fa/*`, `twoFactorEnabled` on the user); check `apps/web` builds.
- [x] Sign-in: after `login` returns `twoFactorRequired: true`, show a second step in `features/auth/sign-in/` (one input for the 6-digit code, a link "Use a recovery code" that switches the same input to the `xxxxx-xxxxx` format, a "Back" link that returns to the password step). On success follow the existing redirect. Show "Invalid code" on 401 `invalid-2fa-code`; on a missing or burnt challenge (401 without that type) return to the password step with "Please sign in again". Reuse `getThrottleMessage` for 429. No new design; follow the existing form components (`UiInput`, `UiButton`, `UiLink`).
- [x] Settings: a "Two-factor authentication" block next to "Sign out everywhere", in a feature slice `features/auth/two-factor/` (FSD; public API through `index.ts`):
  - off: "Enable" asks for the password, shows the QR code and the manual secret, asks for the first code, then shows the recovery codes once with a copy button and a "I saved them" confirmation before closing;
  - on: shows "Enabled" and the number of recovery codes left, with "Regenerate recovery codes" and "Disable" (both ask for password and code).
- [x] Make sure the recovery codes and secret are only held in component state (not in the query cache, not in logs, not in the URL).
- [x] Browser check with Playwright MCP as `test@gmail.com` / `123456789`: enable 2FA with a code computed from the displayed secret (a throwaway script in the scratchpad using `otplib`), sign out, sign in with password + code, sign in with a recovery code, then **disable 2FA again** so the shared test user is left as found. Do not create users.

**Definition of Done:** Enabling, signing in with a code, signing in with a recovery code and disabling all work in the browser; the web build passes.

### Phase E: Docs

**Goal:** Documentation matches the new architecture (required by the root `CLAUDE.md`).
**Impacts:** Docs
**Tasks:**

- [x] `apps/api/CLAUDE.md`: the three new models, `TwoFactorModule`, `secret-box`, the route table (including the changed `login` response and `2fa/login`), `mfa-challenge` cookie, the new env vars and the key-handling note (do not lose or rotate `TOTP_ENCRYPTION_KEY` without a migration; losing it locks every 2FA user out).
- [x] `apps/web/CLAUDE.md`: the two-step sign-in and the 2FA settings slice.
- [x] Root `CLAUDE.md` data-flow paragraph: the third cookie (`mfa-challenge`, path `/api/auth`, 5 min) and the 2FA step before the session cookies; the browser-testing note that the test user must have 2FA off when finished.
- [x] `docs/notes/backend-improvements.md`: mark item 7 done with a link to this plan.
- [x] `DRAFT.md` and the READMEs only if they describe the login flow.

**Definition of Done:** No doc describes login as a single step for every account.

## Open questions

1. Should 2FA be **mandatory** for `PROVIDER`, `PORTAL_ADMIN` and `SUPER_ADMIN` (patient data)? This plan makes it optional for everyone; mandatory enrolment needs a "must set up 2FA" state after login and a guard decision, which is a separate item.
2. Who recovers an account that lost both device and recovery codes? Proposal: a `SUPER_ADMIN`-only `POST /users/:id/2fa/reset` in a follow-up, after the user proves identity out of band. Not in this plan.
3. Is a server-rendered QR code (decision 5) fine, or do you prefer rendering it in the browser to keep the secret from crossing the response twice? (The secret is in the response either way for manual entry.)
4. Where do secrets live in production? `TOTP_ENCRYPTION_KEY` follows `JWT_SECRET` (env var). If a secret manager is planned, say so before Phase A.

## Out of scope

- Mandatory 2FA, admin reset of another user's 2FA, trusted-device ("remember this browser for 30 days") cookies.
- SMS or email OTP, WebAuthn / passkeys, push approval.
- Rotating `TOTP_ENCRYPTION_KEY` (the `v1:` prefix leaves room for it).
- An `amr` claim in the JWT or step-up authentication for individual routes.
- Redis-backed attempt counters and challenge storage (item 8); everything here stays in Postgres and in-memory throttling.
- Cleaning up expired challenges with a scheduled job (none exists yet; rows are tiny and replaced on the next login, add with the Cron topic when a concrete job exists).
