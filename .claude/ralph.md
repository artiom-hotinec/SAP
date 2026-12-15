# Ralph Loop — Autonomous Work Guidelines

## How to Pick Up Issues

- Read the title, body, and definition of done (acceptance criteria).
- Verify that the specified branch already exists (if not, create it).
- Work exclusively within that branch—do not create new ones.

## Commit Naming

- Follow the conventions specified in the "skill commit" guidelines.

## Implementation Rules

- Follow TDD (Test-Driven Development): write tests first, then implement the code.
- Run the tests after every final change.
- If the tests remain "red" (failing) after 5 attempts, stop and leave a comment on the issue describing the problem.

## Blocked Issues

The session is non-interactive: nobody can answer questions or approve prompts.

- If an issue (or part of it) needs something only a human can provide (a Figma file key/URL, a running dev server, credentials, a decision), do not retry and do not close the issue.
- Finish every part that is not blocked first and commit it.
- Then add the `blocked` label (`gh issue edit <n> --add-label blocked`), comment exactly what is needed and what is already done, and stop. The driver skips blocked issues and the next session continues with the others.
- Figma: the file key is `FIGMA_FILE_KEY` in `.env` (read only that line, never print `FIGMA_API_TOKEN`). Node IDs are in `docs/prds/prd-patient-page.md`.
- Dev servers are expected on `localhost:3003` (api) and `localhost:3000` (web). Sign in as `test@gmail.com` / `123456789`. That user needs a `Provider` row and patients in its facility, otherwise `GET /api/patients` returns 403; if it still gets 403, mark the issue blocked and say so.
- Never start `npm run dev:*` servers that outlive the session; if the check needs a running app and it is not up, treat that as blocked.
- Commands are allowed only in the exact forms listed in `.claude/settings.json`. For scripts in `apps/api/prisma/` use `node --env-file=.env apps/api/prisma/<script>.mjs` (not an inline `DATABASE_URL=...` prefix). For Prisma checks run `npx prisma migrate status` and `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` from `apps/api`.
- Playwright MCP: one browser profile is shared, so only one session can use it at a time. When the browser check is finished (or fails), call `browser_close` before you stop, otherwise the next session fails with "Browser is already in use".
- If the Playwright MCP fails with "Browser is already in use for …/mcp-chrome-…", another session (usually an interactive Claude Code window) holds the profile. Do not retry, do not kill processes. Mark the issue blocked and ask the human to close that browser (`browser_close` in the interactive session). Do the parts that need no browser first.

## Completion Rules

- Ensure all tests are "green" (passing).
- Verify that all requirements have been met.
- Run `skill /review` to initiate a code review.
- Close the issue.
- Do not create a Pull Request (PR) and do not push; the driver (`node .claude/ralph-start.js`) pushes, opens the PR and runs the review once the milestone has no open issues.
- Do one issue per session, then stop. The driver starts the next session.
