# PRD: KAM Stats on the Patient Details Page

**Date**: 2026-11-30
**Status**: Draft

## Objective

Let providers see a patient's KAM device therapy stats (usage, blood oxygen, heart rate, snoring, movement) on the patient details page, for the last session, the last 7 and 30 sessions, and against the patient's sleep study. The API already stores therapy sessions but exposes no stats and has no way to record sessions or per-session measurements, so the "KAM Stats" section is missing from the page (it was out of scope in `docs/prds/prd-patient-page.md`, phase 8).

## User Scenarios

- Provider opens a patient who has therapy sessions -> a "KAM Stats" card appears below the profile, device and right-column cards, with the "Last session" tab selected.
- Provider views "Last session" -> sees session hours, date, start and end time on a clock ring, plus Blood Oxygen and Heart Rate (average and a curve over the session), Snoring (total minutes and a timeline of snoring events) and Movement (total count and a timeline of movements).
- Provider opens "7 sessions" -> sees per-session hours as small rings (red when low) and, for Blood Oxygen, Heart Rate, Snoring and Movement, the average and one bar per session.
- Provider opens "30 sessions" -> sees the same metrics for the last 30 sessions, with horizontal bars.
- Provider opens "Compare with sleep study" -> sees, for Blood Oxygen, Heart Rate and Snoring, the 7-session KAM average next to the sleep-study value, with a legend (KAM device, Sleep Study).
- Provider reads a metric card -> sees a status (Normal or Concerning) and can open the info icon for an explanation.
- Provider opens a patient with no sessions -> sees "Stats unavailable. Patient hasn't connected KAM device" instead of charts.
- Provider opens a patient with fewer sessions than the tab asks for (for example 3 of 7) -> sees the sessions that exist, with averages over those.
- Provider opens a patient who has no sleep study -> the comparison tab shows the KAM averages and says there is no sleep-study data to compare.
- Provider opens a patient of another facility by id -> gets "Patient not found", not their stats.
- Stats fail to load -> the card shows an error with a Retry action; the rest of the page still works.

## In Scope

- A "KAM Stats" card on `/patients/[id]` with the tabs Last session, 7 sessions, 30 sessions and Compare with sleep study (with its info icon), matching Figma nodes 3519-22574 (empty), 3519-22900 (Last session), 3519-23173 (7 sessions), 3519-23662 (30 sessions) and 3519-24171 (compare).
- Loading, error and empty states for the card.
- API: read access to the stats of one patient, limited to the caller's facility (another facility's patient is a 404), with documented response types so the web client can be generated.
  - Last session: totals and averages plus the time series needed for the curves and timelines.
  - 7 and 30 sessions: per-session values and averages.
  - Comparison: 7-session averages and the patient's sleep-study values.
- A new store for timestamped per-session measurements (blood oxygen, heart rate, snoring events, movement events) so the Last session curves and timelines can be drawn. Averages for the other tabs come from the existing per-session fields.
- Status (Normal / Concerning) per metric, decided by the API with documented thresholds.
- Unit handling in the comparison (sleep-study snoring is stored in hours, KAM snoring in minutes).
- A seed script that gives the test patient realistic sessions and measurements, so the feature can be checked manually.
- Charts that have text alternatives (screen-reader summaries of values) and a layout that works at the 1440 px design width.
- Updating `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, the root `CLAUDE.md` and the READMEs where structure or data flow changes.

## Out of Scope

- Recording sessions from the KAM device or mobile app (an ingestion endpoint). Sessions and measurements enter the system by seed only in this iteration. Open question 3 asks whether this should change.
- Device pairing and the mobile app.
- Push, email or SMS notifications about stats.
- Exporting or printing stats.
- Editing or deleting sessions.
- Changes to the patient page outside the new card.
- Layouts below the Figma design width beyond what the frames define.
- Automated browser UI tests (manual verification only).

## Technical Constraints

- Backend: `apps/api` (NestJS 12, Prisma 7, PostgreSQL). Every patient route is scoped to the caller's facility through `PatientService.findAccessible`; a patient of another facility is a 404, never a 403. Guard and error conventions follow `apps/api/CLAUDE.md`.
- `TherapySession` today has `startedAt`, `endedAt`, `usageHours`, `leakLpm`, `eventsPerHour`, `movementCount`, `snoringMinutes`, `bloodOxygenPct`, `heartRateBpm`, optional `kalmScore`, `patientId` and `deviceId`. It holds one value per measurement per session, so it cannot draw curves or timelines. Per-session measurements need a new table and a Prisma migration.
- Sleep-study values come from `PatientDto.clinicalInfo` (`sleepStudyBloodOxygenPct`, `sleepStudyHeartRateBpm`, `sleepStudySnoringHours`).
- Every response field and DTO uses `@nestjs/swagger` decorators (arrays with `isArray`, nullable fields with `nullable: true`), because `apps/web` generates its client from `/api/docs-yaml` with orval. After the API change, regenerate with `npm run api:download -w web && npm run api:generate -w web`.
- Frontend: `apps/web` (Next.js 16, React 19, Tailwind 4), Feature-Sliced Design per `apps/web/CLAUDE.md`, read `apps/web/AGENTS.md` first. There is no chart library in the project, so the choice (own SVG or a library) is made in the plan and justified by bundle size and accessibility.
- The browser talks only to `apps/web`; `/api/*` is proxied and uses the httpOnly `access-token` cookie.
- API e2e tests hit the real dev database and must run with only `DATABASE_URL` set (a `JWT_SECRET` in the environment makes auth return 401). Each spec removes the rows it creates.
- Manual browser checks use only the existing user `test@gmail.com` / `123456789`; no other users are created. That user needs a Provider row and a patient with sessions (the seed script).
- The Figma file key is `FIGMA_FILE_KEY` in `.env`; `FIGMA_API_TOKEN` is never printed.
- The storage layout, sampling interval and retention of per-session measurements are decided in the plan; see the open questions.

## Definition of Done (Acceptance Criteria)

- [x] The patient page shows a "KAM Stats" card for a patient with sessions, with four tabs and "Last session" selected by default.
- [ ] Last session shows hours, date, start and end time, Blood Oxygen and Heart Rate averages with curves, Snoring total with an event timeline, and Movement total with an event timeline, matching Figma 3519-22900.
- [ ] 7 sessions and 30 sessions show per-session hours (a ring turns red when usage is below the documented threshold) and, for each of the four metrics, the average and one bar per session, matching Figma 3519-23173 and 3519-23662.
- [x] Compare with sleep study shows the 7-session KAM average and the sleep-study value for Blood Oxygen, Heart Rate and Snoring, in consistent units, with the legend, matching Figma 3519-24171.
- [ ] A patient with fewer sessions than a tab asks for shows the existing sessions and averages over them; no chart shows `NaN`, empty axes or a broken layout.
- [x] A patient with no sessions shows "Stats unavailable. Patient hasn't connected KAM device", matching Figma 3519-22574.
- [ ] A patient with no sleep study shows the KAM averages and a clear "no sleep study" message in the comparison tab.
- [ ] Each metric card shows Normal or Concerning from API-provided status; the thresholds are listed in the API docs and agreed with the product owner.
- [ ] The stats endpoint returns 404 for an unknown patient and for a patient of another facility, and 401 without a valid cookie; a covering e2e test exists for each.
- [ ] API unit tests cover the aggregation (averages, empty and partial ranges, unit conversion, status) and e2e tests cover the response shape for each range.
- [ ] The migration applies cleanly on the dev database and `prisma generate` succeeds.
- [ ] The seed script is idempotent and gives the test patient enough sessions (at least 30, with measurements) to exercise every tab.
- [ ] The generated web client contains the new stats types and functions (regenerated, not edited by hand).
- [ ] Charts have text alternatives, and tab controls work with the keyboard and expose the selected tab to assistive technology.
- [ ] Loading shows a skeleton shaped like the card; a failed request shows an error with Retry while the rest of the page keeps working.
- [ ] Browser check as `test@gmail.com`, side by side with the five Figma nodes at 1440 px width, finds no unexplained differences, with no console errors.
- [x] `npm run lint`, `npx tsc --noEmit` in both apps, `npm run build`, `npm run test:api` and `npm run test:e2e:api` pass.
- [x] `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, the root `CLAUDE.md` and the READMEs describe the new endpoint, table, slices and seed script.

## Open Questions

1. **Status thresholds.** What values make blood oxygen, heart rate, snoring, movement and usage "Normal" or "Concerning" (the design shows both states)? Until the product owner confirms, the plan uses documented placeholder thresholds, as the "active patient" window already does.
2. **Sampling interval and retention.** How often does the device report blood oxygen and heart rate (one value per minute, per five minutes), and how long are raw measurements kept? This sets the size of the new table and the number of points per curve.
3. **Ingestion.** Is a route for the KAM device or mobile app to send sessions and measurements needed now, or is seed data enough until the mobile app exists? This PRD assumes seed only.
4. **Last-session scope.** Is "last session" the newest session by `endedAt` across all of the patient's devices, or only the currently assigned device?
5. **Session ring meaning.** What does the ring around each session's hours mean (hours against a target such as 7 or 8 hours), and what is the red threshold?
6. **"7 sessions" versus "7 days".** The empty-state frame labels the tab "7 days / 30 days" and the other frames "7 sessions / 30 sessions". This PRD follows the populated frames ("sessions"); confirm.
7. **Info icon content.** What text do the info icons next to the metrics and the comparison tab show?
