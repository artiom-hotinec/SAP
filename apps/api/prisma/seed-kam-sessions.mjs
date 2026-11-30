// Seeds therapy sessions for KAM Stats: 35 nightly sessions for Jane Doe's device.
// Alex Minimal (from seed-test-provider.mjs) has no device and no sessions, which is
// the "Stats unavailable" case. Idempotent: does nothing once the device has >= MIN sessions.
// Run `npm run build -w api` and `seed-test-provider.mjs` first.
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

await db.$disconnect();
