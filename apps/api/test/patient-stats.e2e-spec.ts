import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DbService } from './../src/db/db.service.js';
import { MAX_SERIES_POINTS } from './../src/patient/lib/downsample.js';
import { createVerifiedUser } from './helpers/verified-user.js';

/**
 * E2E contract for GET /patients/:id/stats?range=last.
 *
 * - 401 without cookie, 404 for unknown / other-facility patient, 400 for a
 *   non-UUID id or an unsupported range.
 * - `session` is the newest session's summary, or null without sessions.
 * - `range` defaults to `last`.
 */

const PASSWORD = 'Str0ngPassw0rd!';
const DAY = 24 * 60 * 60 * 1000;

const run = `stats${Date.now()}`;
let counter = 0;
const uniq = (prefix: string) => `${prefix}-${run}-${counter++}`;

interface StatsJson {
  range: string;
  session: null | {
    id: string;
    startedAt: string;
    endedAt: string;
    usageHours: number;
    bloodOxygenPct: number | null;
    heartRateBpm: number | null;
    snoringMinutes: number | null;
    movementCount: number | null;
    bloodOxygenSeries: { at: string; value: number }[];
    heartRateSeries: { at: string; value: number }[];
    snoringEvents: { at: string; durationSeconds: number }[];
    movementEvents: { at: string; durationSeconds: number }[];
    bloodOxygenStatus: string | null;
    heartRateStatus: string | null;
    snoringStatus: string | null;
    movementStatus: string | null;
  };
}

describe('Patient stats (e2e)', () => {
  let app: INestApplication<App>;
  let db: DbService;
  let cookie: string;
  let facilityId: string;
  let providerId: string;
  let deviceModelId: string;

  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Cookie', cookie);
  const url = (id: string, q = '?range=last') => `/patients/${id}/stats${q}`;

  const created = {
    patients: [] as string[],
    devices: [] as string[],
    providers: [] as string[],
    users: [] as string[],
    facilities: [] as string[],
  };

  const makeFacility = async () => {
    const f = await db.facility.create({
      data: {
        ein: `${Math.floor(10 + Math.random() * 90)}-${Math.floor(
          1_000_000 + Math.random() * 9_000_000,
        )}`,
        permit: '555333',
        npi: '1567890342',
        name: uniq('Clinic'),
        city: 'Denver',
        state: 'CO',
        phone: '(303) 941-3333',
        address: '13654 Kenzo Lane',
        zip: '80023',
        contactName: 'Conejo Jones',
        contactEmail: `${uniq('contact')}@example.com`,
      },
    });
    created.facilities.push(f.id);
    return f.id;
  };

  const makeProvider = async (facility: string, userId?: string) => {
    const user = userId
      ? { id: userId }
      : await db.user.create({
          data: {
            email: `${uniq('provider')}@example.com`,
            passwordHash: 'x',
            salt: 'x',
            role: 'PROVIDER',
          },
        });
    if (!userId) created.users.push(user.id);
    const p = await db.provider.create({
      data: {
        npi: `${Date.now()}${counter++}`.slice(-10),
        phone: '(303) 941-3333',
        address: '1 Main St',
        dateHired: new Date('2024-01-15'),
        userId: user.id,
        facilityId: facility,
      },
    });
    created.providers.push(p.id);
    return p.id;
  };

  const makePatient = async (facility = facilityId, provider = providerId) => {
    const p = await db.patient.create({
      data: {
        firstName: 'Wayne',
        lastName: 'Bernard',
        email: `${uniq('patient')}@example.com`,
        phone: '(303) 941-5555',
        providerId: provider,
        facilityId: facility,
      },
    });
    created.patients.push(p.id);
    return p;
  };

  const makeDevice = async (patientId: string) => {
    const d = await db.device.create({
      data: {
        deviceId: uniq('(01)DEV'),
        manufactureDate: new Date('2021-08-21'),
        deviceModelId,
        facilityId,
        patientId,
      },
    });
    created.devices.push(d.id);
    return d;
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    db = app.get(DbService);

    const email = `${uniq('user')}@example.com`;
    await createVerifiedUser(db, email, PASSWORD, 'PROVIDER');
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    created.users.push(user.id);
    const login = await http()
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    cookie = ([] as string[])
      .concat(login.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('access-token='))!
      .split(';')[0];

    facilityId = await makeFacility();
    providerId = await makeProvider(facilityId, user.id);
    const model = await db.deviceModel.create({ data: { name: uniq('SAP') } });
    deviceModelId = model.id;
  });

  afterAll(async () => {
    try {
      if (created.patients.length) {
        await db.patient.deleteMany({
          where: { id: { in: created.patients } },
        });
      }
      if (created.devices.length) {
        await db.device.deleteMany({ where: { id: { in: created.devices } } });
      }
      if (deviceModelId) {
        await db.deviceModel.deleteMany({ where: { id: deviceModelId } });
      }
      if (created.providers.length) {
        await db.provider.deleteMany({
          where: { id: { in: created.providers } },
        });
      }
      if (created.users.length) {
        await db.user.deleteMany({ where: { id: { in: created.users } } });
      }
      if (created.facilities.length) {
        await db.facility.deleteMany({
          where: { id: { in: created.facilities } },
        });
      }
    } finally {
      await app?.close();
    }
  });

  it('returns 401 without a token', async () => {
    await http().get(url(randomUUID())).expect(401);
  });

  it('returns 400 for a non-UUID id', async () => {
    await get(url('nope')).expect(400);
  });

  it('returns 400 for an unsupported range', async () => {
    const p = await makePatient();
    await get(url(p.id, '?range=bogus')).expect(400);
  });

  it('returns 404 for an unknown patient', async () => {
    await get(url(randomUUID())).expect(404);
  });

  it("returns 404 for another facility's patient", async () => {
    const otherFacility = await makeFacility();
    const otherProvider = await makeProvider(otherFacility);
    const p = await makePatient(otherFacility, otherProvider);
    await get(url(p.id)).expect(404);
  });

  it('returns a null session for a patient without sessions', async () => {
    const p = await makePatient();
    const res = await get(url(p.id)).expect(200);
    expect(res.body).toEqual({
      range: 'last',
      session: null,
      summary: null,
      comparison: null,
    });
  });

  it("returns the newest session's summary (range defaults to last)", async () => {
    const p = await makePatient();
    const device = await makeDevice(p.id);
    const now = Date.now();
    const older = await db.therapySession.create({
      data: {
        startedAt: new Date(now - 5 * DAY - 7 * 3600_000),
        endedAt: new Date(now - 5 * DAY),
        usageHours: 7,
        bloodOxygenPct: 90,
        patientId: p.id,
        deviceId: device.id,
      },
    });
    const newest = await db.therapySession.create({
      data: {
        startedAt: new Date(now - DAY - 6.5 * 3600_000),
        endedAt: new Date(now - DAY),
        usageHours: 6.5,
        bloodOxygenPct: 96.5,
        heartRateBpm: 62,
        snoringMinutes: 14,
        movementCount: 9,
        patientId: p.id,
        deviceId: device.id,
      },
    });

    const res = await get(`/patients/${p.id}/stats`).expect(200);
    const body = res.body as StatsJson;

    expect(body.range).toBe('last');
    expect(body.session).toEqual({
      id: newest.id,
      startedAt: newest.startedAt.toISOString(),
      endedAt: newest.endedAt.toISOString(),
      usageHours: 6.5,
      bloodOxygenPct: 96.5,
      heartRateBpm: 62,
      snoringMinutes: 14,
      movementCount: 9,
      bloodOxygenSeries: [],
      heartRateSeries: [],
      snoringEvents: [],
      movementEvents: [],
      bloodOxygenStatus: 'NORMAL',
      heartRateStatus: 'NORMAL',
      snoringStatus: 'NORMAL',
      movementStatus: 'NORMAL',
    });
    expect(body.session!.id).not.toBe(older.id);
  });

  it('returns nulls for measurements the session lacks', async () => {
    const p = await makePatient();
    const device = await makeDevice(p.id);
    await db.therapySession.create({
      data: {
        startedAt: new Date(Date.now() - 8 * 3600_000),
        endedAt: new Date(Date.now() - 3600_000),
        usageHours: 7,
        patientId: p.id,
        deviceId: device.id,
      },
    });
    const body = (await get(url(p.id)).expect(200)).body as StatsJson;
    expect(body.session).toMatchObject({
      bloodOxygenPct: null,
      heartRateBpm: null,
      snoringMinutes: null,
      movementCount: null,
    });
  });

  it('returns empty series and null statuses for a session without samples', async () => {
    const p = await makePatient();
    const device = await makeDevice(p.id);
    await db.therapySession.create({
      data: {
        startedAt: new Date(Date.now() - 8 * 3600_000),
        endedAt: new Date(Date.now() - 3600_000),
        usageHours: 7,
        patientId: p.id,
        deviceId: device.id,
      },
    });
    const s = ((await get(url(p.id)).expect(200)).body as StatsJson).session!;
    expect(s.bloodOxygenSeries).toEqual([]);
    expect(s.heartRateSeries).toEqual([]);
    expect(s.snoringEvents).toEqual([]);
    expect(s.movementEvents).toEqual([]);
    expect(s.bloodOxygenStatus).toBeNull();
    expect(s.heartRateStatus).toBeNull();
    expect(s.snoringStatus).toBeNull();
    expect(s.movementStatus).toBeNull();
  });

  it('returns downsampled, ordered series, events and statuses', async () => {
    const p = await makePatient();
    const device = await makeDevice(p.id);
    const start = Date.now() - 10 * 3600_000;
    const session = await db.therapySession.create({
      data: {
        startedAt: new Date(start),
        endedAt: new Date(start + 8 * 3600_000),
        usageHours: 8,
        bloodOxygenPct: 85,
        heartRateBpm: 62,
        snoringMinutes: 5,
        movementCount: 500,
        patientId: p.id,
        deviceId: device.id,
      },
    });
    const N = 600;
    await db.sessionSample.createMany({
      data: Array.from({ length: N }, (_, i) => ({
        sessionId: session.id,
        kind: 'BLOOD_OXYGEN' as const,
        at: new Date(start + (N - 1 - i) * 1000), // inserted in reverse
        value: 90 + (i % 5),
      })),
    });
    await db.sessionSample.createMany({
      data: [
        {
          sessionId: session.id,
          kind: 'HEART_RATE',
          at: new Date(start),
          value: 60,
        },
        {
          sessionId: session.id,
          kind: 'HEART_RATE',
          at: new Date(start + 1000),
          value: 64,
        },
      ],
    });
    await db.sessionEvent.createMany({
      data: [
        {
          sessionId: session.id,
          kind: 'SNORING',
          at: new Date(start + 2000),
          durationSeconds: 30,
        },
        {
          sessionId: session.id,
          kind: 'SNORING',
          at: new Date(start + 1000),
          durationSeconds: 10,
        },
        {
          sessionId: session.id,
          kind: 'MOVEMENT',
          at: new Date(start + 3000),
          durationSeconds: 2,
        },
      ],
    });

    const s = ((await get(url(p.id)).expect(200)).body as StatsJson).session!;

    expect(s.bloodOxygenSeries.length).toBeLessThanOrEqual(MAX_SERIES_POINTS);
    expect(s.bloodOxygenSeries.length).toBeGreaterThan(1);
    const times = s.bloodOxygenSeries.map((x) => Date.parse(x.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(times[0]).toBe(start);
    expect(times.at(-1)).toBe(start + (N - 1) * 1000);

    expect(s.heartRateSeries.map((x) => x.value)).toEqual([60, 64]);
    expect(s.snoringEvents.map((e) => e.durationSeconds)).toEqual([10, 30]);
    expect(s.movementEvents).toHaveLength(1);

    expect(s.bloodOxygenStatus).toBe('CONCERNING');
    expect(s.heartRateStatus).toBe('NORMAL');
    expect(s.snoringStatus).toBe('NORMAL');
    expect(s.movementStatus).toBe('CONCERNING');
  });

  describe('range=7 and range=30', () => {
    const seed = async (patientId: string, count: number) => {
      const device = await makeDevice(patientId);
      const now = Date.now();
      for (let i = 0; i < count; i++) {
        await db.therapySession.create({
          data: {
            startedAt: new Date(now - (i + 1) * DAY),
            endedAt: new Date(now - (i + 1) * DAY + 6 * 3600_000),
            usageHours: i === 0 ? 3 : 7,
            bloodOxygenPct: 95,
            heartRateBpm: 60,
            snoringMinutes: 10,
            movementCount: 20,
            patientId,
            deviceId: device.id,
          },
        });
      }
    };

    it('returns the newest 7 sessions oldest first with averages', async () => {
      const p = await makePatient();
      await seed(p.id, 10);
      const body = (await get(url(p.id, '?range=7')).expect(200)).body;
      expect(body.range).toBe('7');
      expect(body.session).toBeNull();
      expect(body.summary.requested).toBe(7);
      expect(body.summary.sessions).toHaveLength(7);
      const times = body.summary.sessions.map((s: any) =>
        Date.parse(s.startedAt),
      );
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(body.summary.sessions.at(-1).lowUsage).toBe(true);
      expect(body.summary.sessions[0].lowUsage).toBe(false);
      expect(body.summary.averages).toEqual({
        usageHours: 6.4,
        bloodOxygenPct: 95,
        heartRateBpm: 60,
        snoringMinutes: 10,
        movementCount: 20,
      });
      expect(body.summary.statuses).toEqual({
        bloodOxygen: 'NORMAL',
        heartRate: 'NORMAL',
        snoring: 'NORMAL',
        movement: 'NORMAL',
      });
    });

    it('returns up to 30 sessions for range=30', async () => {
      const p = await makePatient();
      await seed(p.id, 32);
      const body = (await get(url(p.id, '?range=30')).expect(200)).body;
      expect(body.summary.requested).toBe(30);
      expect(body.summary.sessions).toHaveLength(30);
    });

    it('handles fewer sessions than asked', async () => {
      const p = await makePatient();
      await seed(p.id, 3);
      const body = (await get(url(p.id, '?range=7')).expect(200)).body;
      expect(body.summary.sessions).toHaveLength(3);
      expect(body.summary.averages.usageHours).toBe(5.7);
    });

    it('returns empty sessions and null averages without sessions', async () => {
      const p = await makePatient();
      const body = (await get(url(p.id, '?range=30')).expect(200)).body;
      expect(body.summary.sessions).toEqual([]);
      expect(body.summary.averages.usageHours).toBeNull();
      expect(body.summary.statuses.bloodOxygen).toBeNull();
    });
  });
});
