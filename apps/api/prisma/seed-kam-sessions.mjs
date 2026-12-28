// Seeds therapy sessions for KAM Stats: 35 nightly sessions for Jane Doe's device.
// Alex Minimal (from seed-test-provider.mjs) has no device and no sessions, which is
// the "Stats unavailable" case. Idempotent: does nothing once the device has >= MIN sessions.
// Run `npm run build -w api` and `seed-test-provider.mjs` first.
// This script does not clear the API's Redis stats cache: with REDIS_URL set, new data shows
// up after STATS_CACHE_TTL_SECONDS (up to 60 s) or after `redis-cli DEL` of the `sap:stats:*` keys.
//
//   DATABASE_URL=... node apps/api/prisma/seed-kam-sessions.mjs
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not configured');
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});

const PATIENT_EMAIL = 'seed.jane.doe@example.com';
const COUNT = 35;
const MIN = 30;

const patient = await db.patient.findUnique({
  where: { email: PATIENT_EMAIL },
  include: { devices: true },
});
const device = patient?.devices[0];
if (!patient || !device)
  throw new Error(
    'Seed patient with a device not found; run seed-test-provider.mjs first',
  );

// Timestamped samples/events for one session, deterministic per session index.
// Blood oxygen / heart rate: one sample every 5 minutes; snoring / movement: events.
const rndAt = (i, salt) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

function measurementsFor(session, i) {
  const start = session.startedAt.getTime();
  const end = session.endedAt.getTime();
  const samples = [];
  for (let t = start, n = 0; t <= end; t += 300_000, n++) {
    samples.push({
      sessionId: session.id,
      kind: 'BLOOD_OXYGEN',
      at: new Date(t),
      value:
        Math.round(
          ((session.bloodOxygenPct ?? 95) +
            (rndAt(i * 1000 + n, 11) - 0.5) * 4) *
            10,
        ) / 10,
    });
    samples.push({
      sessionId: session.id,
      kind: 'HEART_RATE',
      at: new Date(t),
      value: Math.round(
        (session.heartRateBpm ?? 60) + (rndAt(i * 1000 + n, 12) - 0.5) * 12,
      ),
    });
  }
  const events = [];
  const mark = (kind, count, maxSeconds, salt) => {
    for (let n = 0; n < count; n++) {
      events.push({
        sessionId: session.id,
        kind,
        at: new Date(start + rndAt(i * 1000 + n, salt) * (end - start)),
        durationSeconds: Math.round(
          10 + rndAt(i * 1000 + n, salt + 1) * maxSeconds,
        ),
      });
    }
  };
  mark('SNORING', Math.min(session.snoringMinutes ?? 0, 40), 600, 13);
  mark('MOVEMENT', Math.min(session.movementCount ?? 0, 80), 30, 15);
  return { samples, events };
}

const existing = await db.therapySession.count({
  where: { deviceId: device.id },
});
if (existing >= MIN) {
  console.log(`Skipped: device already has ${existing} sessions.`);
} else {
  // Deterministic pseudo-random in [0, 1) so values look varied but are stable.
  const rnd = (i, salt) => {
    const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const between = (i, salt, min, max) => min + rnd(i, salt) * (max - min);
  const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const data = [];
  for (let i = 0; i < COUNT; i++) {
    // i = 0 is last night; each session starts 22:00-00:30 UTC the evening before.
    const startedAt = new Date(
      today.getTime() - i * 86_400_000 - 2 * 3_600_000 + rnd(i, 1) * 9_000_000,
    );
    const usageHours = round(between(i, 2, 4.5, 8.5));
    const endedAt = new Date(startedAt.getTime() + usageHours * 3_600_000);
    data.push({
      patientId: patient.id,
      deviceId: device.id,
      startedAt,
      endedAt,
      usageHours,
      leakLpm: round(between(i, 3, 4, 28)),
      eventsPerHour: round(between(i, 4, 0.5, 9)),
      movementCount: Math.round(between(i, 5, 20, 140)),
      snoringMinutes: Math.round(between(i, 6, 5, 90)),
      bloodOxygenPct: round(between(i, 7, 91, 98)),
      heartRateBpm: Math.round(between(i, 8, 52, 72)),
      kalmScore: Math.round(between(i, 9, 60, 95)),
    });
  }

  const { count } = await db.therapySession.createMany({
    data,
    skipDuplicates: true,
  });
  console.log(`Seeded ${count} sessions for ${PATIENT_EMAIL}.`);
}

// Measurements for every session of the device that has none yet (idempotent).
{
  const sessions = await db.therapySession.findMany({
    where: { deviceId: device.id, samples: { none: {} }, events: { none: {} } },
    orderBy: { startedAt: 'desc' },
  });
  let samples = 0;
  let events = 0;
  for (const [i, session] of sessions.entries()) {
    const m = measurementsFor(session, i);
    samples += (await db.sessionSample.createMany({ data: m.samples })).count;
    events += (await db.sessionEvent.createMany({ data: m.events })).count;
  }
  console.log(
    `Seeded ${samples} samples and ${events} events for ${sessions.length} sessions.`,
  );
}

await db.$disconnect();
