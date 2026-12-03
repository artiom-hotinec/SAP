# GraphQL later: feasibility and triggers

Decision: not now. Keep REST plus the orval-generated client. GraphQL stays an option for later, and NestJS
can run it next to REST in the same app, so it can be adopted one module at a time.

## Why it is feasible later

- **Prisma is a good base.** Resolvers call the same services as today; business logic does not change.
- **Incremental adoption.** Add `@nestjs/graphql` (Apollo or Yoga), expose `/graphql` next to the REST
  controllers, and migrate module by module. REST keeps working for web.
- **Auth carries over.** Guards work in GraphQL with a context adapter, so cookie and Bearer auth still apply.

## What it costs

- **Web client pipeline.** Web uses orval to generate typed hooks from the OpenAPI schema. GraphQL would replace
  it with GraphQL Code Generator and a client such as urql or Apollo, and the `entities/*/api` slices in
  `apps/web` would be rewritten.
- **Swagger and DTOs.** DTO validation and OpenAPI docs do not map over. Use GraphQL schema types;
  `class-validator` remains usable on inputs.
- **Performance traps.** Nested queries cause N+1 problems and need DataLoader. Stats aggregates need
  query-depth and complexity limits.
- **Caching and errors.** HTTP caching gets harder. Every response is a 200 with an `errors` array, which
  affects the global exception filter planned in `docs/notes/backend-improvements.md`.
- **File uploads.** `patient-document` uploads are awkward in GraphQL and would stay on REST.

## Triggers: when it would be worth it

- The mobile app and web need very different data shapes from the same entities, and many near-duplicate
  endpoints appear (see `docs/notes/mobile-app-react-native.md`).
- Screens such as patient details need many nested resources, and one round trip would replace several calls.
- The API is exposed to third-party consumers who need flexible queries.

None of these apply yet; the patient page works with a few REST calls.

## Keeping the option open

- Keep logic in services, not controllers, so resolvers can reuse it.
- Keep entity and DTO naming consistent.
- Do not let `apps/web` assume REST outside the `entities/*/api` layer.

## If adopted: first steps

1. Add `@nestjs/graphql` with a code-first schema and one read-only resolver (for example patients).
2. Add DataLoader and depth/complexity limits before exposing nested fields.
3. Set up GraphQL Code Generator for one web slice and compare against orval before migrating more.
4. Update `CLAUDE.md` (data flow, commands) and `apps/web/CLAUDE.md` in the same change.
