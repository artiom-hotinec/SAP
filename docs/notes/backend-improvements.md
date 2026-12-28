# Backend improvements: what applies to SAP from three NestJS courses

SAP is a NestJS monolith (Prisma/Postgres, JWT in an httpOnly cookie, cookie-parser, Swagger) with modules for
auth, patient, device, statistics, storage and others. This doc maps topics from three courses onto it.
Part 1 is a microservices course (cinema booking: gRPC, RabbitMQ, Redis, observability); most of its
service-splitting does not fit, but the cross-cutting practices do. Part 2 is a NestJS fundamentals course;
most of it is already in the project. Part 3 covers account security (email, password recovery, 2FA, OAuth,
reCAPTCHA); it matters most because SAP handles patient data.

## Part 1: Microservices course

### Worth implementing (fits the monolith)

| Course topic                | What it means for SAP                                                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refresh logic               | Short-lived access token plus rotating refresh token. Check what `auth/` already does (`cookie.service.ts`, `auth.guard.ts`).                                                                                               |
| Guards and decorators       | Guard and `session-info.decorator.ts` exist. Likely missing: role-based access (provider vs. admin).                                                                                                                        |
| Custom env validation       | Validate `DATABASE_URL`, `JWT_SECRET`, etc. at startup via `@nestjs/config` and a schema. Cheap and useful.                                                                                                                 |
| Error handling              | Consistent typed errors over HTTP using a global exception filter. The gRPC specifics don't apply.                                                                                                                          |
| Redis and caching           | Cache `statistics` aggregates (KAM stats), store or revoke refresh tokens, rate limiting. Caching is the best fit. **Done** for stats, the access-token denylist and rate limits (item 8); refresh tokens stay in Postgres. |
| OTP, email, SMS             | Password reset, email verification or 2FA. Queue with BullMQ (Redis), no RabbitMQ needed.                                                                                                                                   |
| Observability               | `/metrics` for Prometheus, Grafana dashboards, structured logs, `@nestjs/terminus` health checks. Jaeger and Loki optional.                                                                                                 |
| Docker for the whole system | Extend `docker-compose.yml` beyond the DB: api, web, later Redis.                                                                                                                                                           |
| Seeder                      | Already covered by the `seed-*.mjs` scripts.                                                                                                                                                                                |
| GitHub Actions              | CI for lint, test, build. Check `.github/` first.                                                                                                                                                                           |
| Telegram auth               | Only if a login or notification channel is wanted. Product decision.                                                                                                                                                        |

### Possible later, with caveats

- Notification module: an internal Nest module with a queue, not a separate service.
- Payment, refund and booking logic: only if billing for therapy sessions is added. The domain patterns carry over (idempotency, state machines), the service split does not.
- DDD: useful for `patient` and `statistics`, but a large refactor with little payoff now.

### Not applicable

- gRPC, Protocol Buffers, contracts package: only pay off with multiple services.
- Gateway, Users, Auth, Movie, Theater, Screening, Payment and Media (Go) services: cinema-specific; splitting SAP adds complexity without benefit.
- RabbitMQ, TypeORM, Drizzle, Postgres.js, manual SQL migrations: Prisma already covers this.
- Publishing an npm package (`@teacinema/passport`): not needed.

## Part 2: NestJS fundamentals course

### Already in place

- Prisma 7, global `ValidationPipe({ whitelist: true })` in `main.ts`, `@nestjs/swagger`, JWT auth via `auth.guard.ts`.
- Custom param decorator (`session-info.decorator.ts`) and custom pipe (`gtin.pipe.ts`).
- `storage` and `patient-document` modules for files; unit and e2e tests.

### Worth implementing

| Topic           | What it means for SAP                                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filters         | Global exception filter with consistent error shapes. Map Prisma errors (P2002 to 409, P2025 to 404). Highest value; overlaps Part 1 error handling. |
| Interceptors    | Request logging with timing; optionally response mapping.                                                                                            |
| Logging         | Use Nest `Logger` consistently, or `nestjs-pino` for structured logs. Few files use a logger today.                                                  |
| Middleware      | Request ID / correlation ID for logs. Small; pairs with logging.                                                                                     |
| CORS            | No `enableCors` today. Not needed while Next proxies `/api/*`; add if another origin calls the API directly.                                         |
| Versioning      | `app.enableVersioning()` is cheap; worth doing before external consumers exist.                                                                      |
| Dynamic modules | Configurable `storage` (local vs. S3) or a future cache module. Only once there is a second implementation.                                          |
| Cron            | Scheduled jobs (expired tokens, old uploads, precomputed stats). Add when a concrete job exists.                                                     |
| Testing         | Expand e2e coverage, especially the guard and cookie flow.                                                                                           |

### Skip

- TypeORM and GraphQL: Prisma plus REST with the orval-generated client already cover this; GraphQL would break that pipeline.
- WebSockets: only for live updates (for example streaming session data to the patient page). Product decision.
- HttpModule (Spotify example): only if an external API is integrated.
- Basics (entity generation, Module/Controller/param decorators): nothing new.

## Part 3: Account security course

Not yet checked against `auth/` and `password/`: confirm what exists before starting.

| Topic              | Fit                  | What it means for SAP                                                                                                                                                                                                                |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Email confirmation | High                 | Email a token link on registration and block login until confirmed. Needs a mail transport (`@nestjs-modules/mailer` or `nodemailer`) and a token table in Prisma. Do first; the next two depend on mail.                            |
| Mail server setup  | Required             | SMTP or an API-based service (Resend, SES) in production. In dev, run Mailpit or MailHog in `docker-compose.yml` so no real mail goes out.                                                                                           |
| Password recovery  | High                 | `POST /auth/forgot-password` and `POST /auth/reset-password` with a single-use, short-lived token; store only its hash. Same response whether or not the email exists. Build on the `password` module.                               |
| 2FA                | High for this domain | TOTP (`otplib` plus QR code): setup, verify at login, recovery codes. Email OTP is simpler but weaker. Changes the login flow, so the web app needs a second step.                                                                   |
| OAuth              | Medium               | Google sign-in via Passport or `openid-client`. Useful only if providers have Google accounts. Decide the account-linking rule (match by email?) first.                                                                              |
| reCAPTCHA          | Low                  | Guards login, register and forgot-password from bots. Rate limiting (`@nestjs/throttler`) is in place on the auth routes and covers most of this without a third-party script; consider Cloudflare Turnstile if a captcha is wanted. |

Overlap with Part 1 ("OTP, email, SMS"): a BullMQ queue for mail is optional; sending directly is fine to start.

## Suggested order (all parts)

1. Env validation, then a global exception filter with Prisma error mapping. **Done**; see `docs/plans/plan-env-and-exception-filter.md`.
2. Logger, request-ID middleware and access log. **Done**; see `docs/plans/plan-logging-request-id.md`. The access log is written by the middleware, not an interceptor.
3. Mail infrastructure (Mailpit in compose, mailer module), then email confirmation. **Done**; see `docs/plans/plan-mail-email-confirmation.md`.
4. Password recovery. **Done**; see `docs/plans/plan-password-recovery.md`.
5. Rate limiting on auth routes (stand-in for reCAPTCHA). **Done**; see `docs/plans/plan-auth-rate-limiting.md`. Counters are in memory without `REDIS_URL` and in Redis with it (item 8).
6. Refresh tokens and role guards. **Done**; see `docs/plans/plan-refresh-tokens-role-guards.md`. Refresh tokens live in Postgres; with `REDIS_URL` set, the access-token denylist (item 8) revokes the 15-min JWT at once.
7. TOTP 2FA with recovery codes. **Done**; see `docs/plans/plan-totp-2fa.md`. Optional for every role; mandatory 2FA for staff and an admin reset are open questions in that plan.
8. Redis: cache stats first, then token revocation and rate limiting. **Done**; see `docs/plans/plan-redis.md`. Optional (`REDIS_URL`): stats cache, access-token denylist and rate-limit storage; refresh tokens, 2FA counters and mail tokens stay in Postgres.
9. Health checks and Prometheus metrics; compose entries for api, web and Redis.
10. Versioning and CORS, if external clients are planned.
11. OAuth and reCAPTCHA only if a real need appears.

Work one item at a time and confirm before moving to the next.
