# Plan: KAM Stats on the Patient Details Page

**PRD:** docs/prds/prd-kam-stats.md
**Date:** 2026-11-30

Open questions in the PRD (thresholds, sampling interval, ingestion, "last session" scope, ring meaning, tab labels, info text) are not answered yet. The plan uses documented placeholders where it needs a value (thresholds, 1 sample per minute, newest session across all devices, ring = hours against 7 h, tab labels "sessions", short info texts) and keeps them in one config place per app so they are easy to change.

## Implementation Phases

### Phase 1: Tracer bullet — Last session summary from existing data

**Goal:** A provider opens a patient and sees the "KAM Stats" card with the tab control, the Last session numbers (hours, date, start/end, averages and totals from the existing session fields), and the empty, loading and error states. No new table yet.
**Impacts:** Backend / Frontend / Database (seed only)
**Tasks:**

- [x] Seed script (idempotent, `apps/api/prisma/` next to `seed-test-provider.mjs`): at least 30 sessions with realistic values for the test patient's device, plus a second patient with no sessions.
- [x] Tests first, then `GET /patients/:id/stats?range=last`: returns the newest session's summary, `null` session for a patient without sessions; scoped with `findAccessible` (404 for unknown or other-facility patient, 401 without cookie). Response DTOs with Swagger decorators.
- [x] Regenerate the web client (`api:download`, `api:generate`) and add the stats entity (`entities/patient-stats`: query hook, public `index.ts`).
- [x] `KamStatsCard` (view-level section on the patient page): tab control (keyboard accessible, selected tab exposed), Last session summary (hours, date, start/end, averages, totals), skeleton, error with Retry, empty state "Stats unavailable. Patient hasn't connected KAM device".
- [x] Update `apps/web/CLAUDE.md` and `apps/api/CLAUDE.md` for the endpoint and card.

**Tests:** API unit tests for the summary mapping (newest session, no sessions); e2e for 200 / 404 (unknown and other facility) / 401. Manual browser check as `test@gmail.com` with the patient that has sessions and the one without (Figma 3519-22574 for the empty state); `npm run lint`, `tsc` and `build` pass.

**Definition of Done:** `/patients/[id]` shows the KAM Stats card with real Last session numbers for the seeded patient and the "Stats unavailable" state for the patient without sessions; tests pass.

### Phase 2: Per-session measurements and Last session charts

**Goal:** The Last session tab matches Figma 3519-22900: curves for blood oxygen and heart rate, timelines for snoring and movement, the clock ring, and a Normal / Concerning status per metric.
**Impacts:** Database / Backend / Frontend
**Tasks:**

- [x] Migration and Prisma model for timestamped per-session measurements (blood oxygen, heart rate, snoring events, movement events; cascade with the session); `prisma generate`; extend the seed with samples for every seeded session.
- [x] Tests first, then extend `range=last` with the series (downsampled to a fixed maximum number of points per metric) and a status per metric from a documented threshold config (`apps/api`).
- [x] Regenerate the client; add the chart pieces in `shared/ui` or the stats entity: line curve, event timeline, clock ring and status smiley, as inline SVG with text alternatives (value summaries for screen readers).
- [x] Wire the Last session tab to the new data (Blood Oxygen, Heart Rate, Snoring, Movement cards with icon, info icon, status).
- [x] Docs: `apps/api/CLAUDE.md` (table, thresholds, seed), `apps/web/CLAUDE.md` (chart components).

**Tests:** API unit tests for downsampling and status thresholds; e2e for the series shape and a session without samples (charts hidden, totals still shown). Browser check against Figma 3519-22900 at 1440 px, console clean.

**Definition of Done:** Last session tab matches the Figma frame for the seeded patient; a session without samples still renders its totals without errors; migration applies cleanly.

### Phase 3: 7 sessions and 30 sessions tabs

**Goal:** The 7 and 30 session tabs show per-session hours rings and, for each metric, the average and one bar per session (Figma 3519-23173 and 3519-23662).
**Impacts:** Backend / Frontend
**Tasks:**

- [x] Tests first, then `range=7|30` on the stats endpoint: per-session values (hours, blood oxygen, heart rate, snoring minutes, movements), averages over the sessions that exist, status per metric, and fewer sessions than asked handled without `NaN`.
- [x] Regenerate the client; extend the stats entity types and query key by range.
- [x] Per-session hours rings (red below the threshold), vertical bar chart (7) and horizontal bar chart (30) with text alternatives.
- [x] Wire the 7 and 30 tabs (metric cards with averages and status); keep the selected tab's data cached when switching.
- [x] Docs: `apps/api/CLAUDE.md` and `apps/web/CLAUDE.md` for the ranges and bar charts.

**Tests:** API unit tests for averages, partial ranges (3 of 7 sessions, 1 session) and the ring threshold; e2e for `range=7` and `range=30` shapes. Browser check against both Figma frames, including a patient with only a few sessions; console clean.

**Definition of Done:** Both tabs match their Figma frames for the seeded patient; a patient with 3 sessions shows 3 bars and correct averages.

### Phase 4: Compare with sleep study

**Goal:** The comparison tab shows the 7-session KAM average next to the sleep-study value for Blood Oxygen, Heart Rate and Snoring (Figma 3519-24171).
**Impacts:** Backend / Frontend
**Tasks:**

- [x] Tests first, then `range=compare` (or the agreed shape): 7-session averages, the sleep-study values from `clinicalInfo`, snoring in hours on both sides (KAM minutes converted), `null` sleep-study values when the patient has none.
- [x] Regenerate the client; extend the stats entity types.
- [x] Comparison cards with the grey KAM and orange Sleep Study values and the legend; a clear "no sleep study" message when the values are `null`.
- [x] Docs: `apps/api/CLAUDE.md` and `apps/web/CLAUDE.md` for the comparison and the unit rule.

**Tests:** API unit tests for the unit conversion and missing sleep study; e2e for a patient with and one without sleep-study data. Browser check against Figma 3519-24171 and the no-sleep-study case.

**Definition of Done:** The comparison tab matches Figma for a patient with a sleep study and shows the KAM averages with the "no sleep study" message for one without.

### Phase 5: Verification and documentation

**Goal:** Everything in the PRD's definition of done is checked and documented.
**Impacts:** Backend / Frontend
**Tasks:**

- [x] Side-by-side check of the five Figma nodes in the browser at 1440 px as `test@gmail.com`; fix differences.
- [x] Accessibility pass: tab keyboard behaviour and selected state, chart text alternatives, focus order.
- [x] Review FSD imports and public APIs of the new slices; check the migration, seed idempotency (run twice) and the generated client (no hand edits).
- [x] Final docs: `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, root `CLAUDE.md` and the READMEs match the new structure; record the placeholder values and the PRD open questions that remain.
- [x] Full regression: `npm run lint`, `tsc` in both apps, `npm run build`, `npm run test:api`, `npm run test:e2e:api` (with only `DATABASE_URL` set), and a manual run of every tab and state with a clean console.

**Tests:** Manual regression of the PRD user scenarios (every tab, empty, partial sessions, no sleep study, other-facility 404, failed load with Retry); the checks listed in the last task.

**Definition of Done:** Every acceptance criterion in `docs/prds/prd-kam-stats.md` is ticked and the checks above pass.
