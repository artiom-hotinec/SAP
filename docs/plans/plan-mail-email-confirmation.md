# Plan: Mail infrastructure and email confirmation

**Source:** item 3 in `docs/notes/backend-improvements.md` (Part 3: "Email confirmation" and "Mail server setup")
**Date:** 2026-12-04
**Status:** plan only, nothing implemented yet.

## Current state

- `POST /auth/register` creates the user and signs them in at once (sets the `access-token` cookie). `POST /auth/login` checks only the password.
- `User` has no verified flag. It has unused `resetToken` / `resetTokenExpiresAt` columns; password recovery (item 4) will decide their fate, so this plan does not touch them.
- There is no mail transport, no mail env vars and no mail service in `docker-compose.yml` (only `db`).
- `apps/web` has a sign-in page (`src/app/sign-in`) but no sign-up page, so registration is API-only today (and used by e2e tests).
- Env is validated in `src/config/env.validation.ts` (class-validator); the API refuses to start on a bad config.
- Existing users, including the browser-test user `test@gmail.com`, were created without confirmation. Blocking login would lock them out unless they are backfilled.
- E2E specs build the app from `AppModule`, so the mail module must work there without a real SMTP server.

## Decisions (change if you disagree)

1. Use `nodemailer` directly behind our own `MailService`, not `@nestjs-modules/mailer`. Fewer dependencies and templates are just functions. `MailService` is the single place to swap in Resend or SES later.
2. Dev mail goes to Mailpit (SMTP `localhost:1025`, web UI `localhost:8025`) added to `docker-compose.yml`. Nothing leaves the machine.
3. Mail env vars: `MAIL_HOST`, `MAIL_PORT`, `MAIL_FROM`, optional `MAIL_USER` / `MAIL_PASSWORD`, `MAIL_SECURE`, and `WEB_URL` (base for links in the email). Defaults match Mailpit, so `npm run dev:api` works with no extra setup. Unlike `DATABASE_URL`, mail is not required to boot; a failed send is logged, not fatal.
4. In e2e, `MailService` is replaced by an in-memory fake that records messages, so tests read the token without SMTP.
5. Confirmation token: 32 random bytes, sent as base64url in the link, stored only as a SHA-256 hash in a new `EmailVerificationToken` table (`userId`, `tokenHash` unique, `expiresAt`, `usedAt`). Valid for 24 hours, single use. A new token invalidates older unused ones for that user.
6. `User.emailVerifiedAt DateTime?`. A migration backfills it with `now()` for all existing users, so nobody is locked out.
7. `register` creates the user, sends the mail, and does not sign them in: no cookie, no `accessToken` in the response. The response body stays small (`{ email }`-style, no tokens).
8. `login` with a correct password but an unconfirmed email returns 403 with `{ type: 'email-not-verified' }`. A wrong password still returns 401 first, so the response doesn't reveal whether an address is registered or confirmed to someone without the password.
9. `POST /auth/confirm-email` (body `{ token }`) marks the user verified and returns 200. Invalid, expired and used tokens all return the same 400 `{ type: 'invalid-token' }`. It does not sign the user in.
10. `POST /auth/resend-confirmation` (body `{ email }`) always returns 200 with the same body, whether or not the email exists or is already confirmed. It sends only for an existing unconfirmed user. Rate limiting for it comes with item 5; until then it has a per-user cooldown (no new token if one was created in the last 60 seconds).
11. Mail is sent directly in the request, with a short timeout; no BullMQ yet (as the notes allow). If the send fails on register, the user is still created and can use resend; the failure is logged with the request ID, without the address or token.
12. The token and the email address are never logged. The link is built from `WEB_URL`, so it points at `apps/web`, which calls the API through the `/api/*` rewrite.

## Implementation Phases

### Phase A: Mail infrastructure

**Goal:** The API can send a mail that shows up in Mailpit.
**Impacts:** Backend, Infra
**Tasks:**

- [x] Add the `mailpit` service to `docker-compose.yml` (ports `${MAIL_SMTP_PORT:-1025}` and `${MAIL_UI_PORT:-8025}`) and the vars to `.env.example`.
- [x] Tests first: `validateEnv` cases for the mail vars (defaults, invalid port, invalid `MAIL_SECURE`).
- [x] Add the mail vars to `src/config/env.validation.ts`.
- [x] `npm i nodemailer -w api` and `npm i -D @types/nodemailer -w api`.
- [x] Add `src/mail/mail.module.ts` and `src/mail/mail.service.ts`: `send({ to, subject, text, html })` over a nodemailer transport built from config. Log failures through Nest's `Logger` (`AppLogger` adds the request ID) without the address.
- [x] Add `src/mail/templates/confirm-email.ts`: a function returning `{ subject, text, html }` for a link. Escape the link in HTML.
- [x] Unit test `MailService` with a stubbed transport (success, and failure is logged and rethrown as a typed error).
- [x] Add a test helper (`test/helpers/fake-mail.ts` or similar) that overrides `MailService` and exposes the sent messages.

**Tests:** Env and `MailService` unit tests. Manual check: `docker compose up -d mailpit`, send one test mail, see it at `localhost:8025`.

**Definition of Done:** `MailService.send` delivers to Mailpit in dev, and e2e can swap it for the fake.

### Phase B: Schema and token service

**Goal:** Confirmation tokens can be issued and consumed safely.
**Impacts:** Backend, Database
**Tasks:**

- [x] Add `emailVerifiedAt` to `User` and the `EmailVerificationToken` model; migration backfills `emailVerifiedAt = now()` for existing users. Regenerate the Prisma client.
- [x] Update `prisma/seed-test-provider.mjs` (and any other seed that creates users) to set `emailVerifiedAt`.
- [x] Tests first: token service unit tests. Issue returns a raw token and stores only its hash; consume succeeds once; expired, used and unknown tokens fail the same way; issuing a new token invalidates earlier unused ones.
- [x] Add `src/auth/email-verification.service.ts` with `issue(userId)` and `consume(rawToken)`. Compare hashes, not raw tokens.

**Tests:** Unit tests above; `zz-schema.e2e-spec.ts` still passes after the migration.

**Definition of Done:** Migration applies on a DB with existing users and leaves them verified; token behaviour is covered by tests.

### Phase C: Register, confirm, resend, login gate

**Goal:** A new account must confirm its email before it can sign in.
**Impacts:** Backend
**Tasks:**

- [x] Tests first (e2e, using the fake mail): register sends exactly one mail and sets no cookie; login before confirmation returns 403 `email-not-verified`; login with a wrong password returns 401; confirm with the token from the mail returns 200 and login then works; reusing the token and an expired token return 400 `invalid-token`; resend returns the same 200 for unknown, unconfirmed and confirmed emails and sends only for the unconfirmed one; resend inside the cooldown sends nothing.
- [x] Change `AuthService.signUp` to create the user, issue a token and send the mail; remove the sign-in from register and update `AuthController.signUp` (no cookie, new response DTO).
- [x] Add the `email-not-verified` check to `AuthService.signIn`, after the password check.
- [x] Add `POST auth/confirm-email` and `POST auth/resend-confirmation` with DTOs (`@IsEmail`, `@IsString`) and Swagger decorators.
- [x] Fix existing e2e specs and helpers that register and then use the returned cookie or token (`auth.e2e-spec.ts` and others): they should create verified users directly through Prisma or the confirm flow.
- [x] Regenerate the web API client (orval) since the OpenAPI schema changed; check that `apps/web` still builds.

**Tests:** The e2e cases above, plus the full existing suites.

**Definition of Done:** An unconfirmed user can't log in, confirming unlocks login, and none of the new routes reveal whether an address is registered.

### Phase D: Web page for the link

**Goal:** The link in the email lands on a working page.
**Impacts:** Frontend
**Tasks:**

- [x] Add a confirm page under `apps/web/src/app/` (for example `confirm-email?token=...`) that calls `POST /auth/confirm-email` and shows success (link to sign in) or an invalid/expired message with a resend form. Follow FSD in `apps/web/CLAUDE.md` (a `features/auth/confirm-email` slice).
- [x] Make the sign-in form show the `email-not-verified` case with a "resend" action.
- [x] Allow the new page in `src/proxy.ts` for signed-out users.
- [x] Check it in the browser with Mailpit and the `test@gmail.com` rule from `CLAUDE.md` (do not create extra users in the dev DB; use the fake-mail e2e for the register flow).

**Definition of Done:** Clicking the link in a Mailpit message confirms the account; an expired link offers a resend.

### Phase E: Docs

**Goal:** The docs describe the new behaviour.
**Impacts:** Docs
**Tasks:**

- [x] Update `apps/api/CLAUDE.md`: a "Mail" section (vars, Mailpit, fake in e2e, never log token or address) and the registration/login flow; update "Structure" for `src/mail/`.
- [x] Update the root `CLAUDE.md` commands (`docker compose up -d mailpit`) and `.env.example` notes; update `apps/web/CLAUDE.md` if the new slice needs it.
- [x] Tick item 3 in `docs/notes/backend-improvements.md`.
- [ ] Run `npm run test:api`, `npm run test:e2e:api`, `npm run lint` and `npm run build`.

**Definition of Done:** All checks pass and the docs match the code.

## Not in scope

- Password recovery (item 4). It will reuse `MailService` and the token pattern; the old `resetToken` columns are left alone until then.
- Rate limiting on the auth routes (item 5). Only the resend cooldown is here.
- BullMQ or any queue for mail.
- A public sign-up page in the web app (none exists today).
- Production mail provider setup (Resend, SES). Production only needs the `MAIL_*` vars.
- Changing the email on an existing account (would need the same confirmation flow).

## Open questions

1. Should `register` stop signing the user in? It is the safest reading of "block login until confirmed", but it changes the API response that the web client may use later.
2. Is 24 hours the right lifetime for the confirmation link?
3. Is a web confirm page (Phase D) wanted in this branch, or should the branch stay API-only for now and have the page as a follow-up?
4. ~~Should existing users be backfilled as verified (the plan's default), or be asked to confirm on their next login?~~ **Decided: backfilled as verified.** The migration sets `emailVerifiedAt = now()` for every existing user, so nobody is locked out (decision 6).
