import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { Redis } from 'ioredis';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DbService } from '../src/db/db.service.js';
import { createUserWithRole } from './helpers/verified-user.js';

/**
 * E2E contract for the stats cache (needs a running Redis, `docker compose
 * up -d redis`).
 *
 * - GET /statistics: the second call inside the TTL returns the first
 *   value even though a count changed; the value sits under `stats:global`.
 * - GET /patients/:id/stats: cached per patient and per range under
 *   `stats:patient:{id}:{range}`, written only after the access check.
 * - A caller from another facility still gets 404, never a cached body, and
 *   a rejected call writes nothing. 401 and 403 are unchanged on a warm cache.
 *
 * The spec uses its own key prefix and removes every key it created.
 */

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const PREFIX = `sap-test-${Date.now()}:`;
// ConfigModule validates when app.module.js is imported, so set the env first.
process.env.REDIS_URL = REDIS_URL;
process.env.REDIS_KEY_PREFIX = PREFIX;
process.env.STATS_CACHE_TTL_SECONDS = '60';
const { AppModule } = await import('../src/app.module.js');

const DAY = 24 * 60 * 60 * 1000;
const RANGES = ['last', '7', '30', 'compare'] as const;

const run = `cache${Date.now()}`;
let counter = 0;
const uniq = (prefix: string) => `${prefix}-${run}-${counter++}`;

describe('Stats cache (e2e)', () => {
  let app: INestApplication<App>;
  let db: DbService;
  let redis: Redis;
  let cookie: string;
  let facilityId: string;
  let providerId: string;
  let deviceModelId: string;

  const http = () => request(app.getHttpServer());
  const get = (url: string, c = cookie) => http().get(url).set('Cookie', c);
  const statsUrl = (id: string, range: string) =>
    `/patients/${id}/stats?range=${range}`;
  const statsKey = (id: string, range: string) =>
    `${PREFIX}stats:patient:${id}:${range}`;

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

  const makeProvider = async (facility: string, userId: string) => {
    const p = await db.provider.create({
      data: {
        npi: `${Date.now()}${counter++}`.slice(-10),
        phone: '(303) 941-3333',
        address: '1 Main St',
        dateHired: new Date('2024-01-15'),
        userId,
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
    const device = await db.device.create({
      data: {
        deviceId: uniq('(01)DEV'),
        manufactureDate: new Date('2021-08-21'),
        deviceModelId,
        facilityId: facility,
        patientId: p.id,
      },
    });
    created.devices.push(device.id);
    return { id: p.id, deviceId: device.id };
  };

  const addSession = (
    patient: { id: string; deviceId: string },
    daysAgo: number,
    usageHours: number,
  ) =>
    db.therapySession.create({
      data: {
        startedAt: new Date(Date.now() - daysAgo * DAY - usageHours * 3600_000),
        endedAt: new Date(Date.now() - daysAgo * DAY),
        usageHours,
        bloodOxygenPct: 95,
        patientId: patient.id,
        deviceId: patient.deviceId,
      },
    });

  const clearKeys = async () => {
    const keys = await redis.keys(`${PREFIX}*`);
    if (keys.length) await redis.del(...keys);
  };

  beforeAll(async () => {
    redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.ping().catch(() => {
      throw new Error(`Redis is not reachable at ${REDIS_URL}`);
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
    db = app.get(DbService);

    const session = await createUserWithRole(
      app,
      db,
      'PROVIDER',
      `${uniq('user')}@example.com`,
    );
    created.users.push(session.id);
    cookie = session.cookie;

    facilityId = await makeFacility();
    providerId = await makeProvider(facilityId, session.id);
    const model = await db.deviceModel.create({ data: { name: uniq('SAP') } });
    deviceModelId = model.id;
  });

  beforeEach(clearKeys);

  afterAll(async () => {
    try {
      await clearKeys();
      await db.patient.deleteMany({ where: { id: { in: created.patients } } });
      await db.device.deleteMany({ where: { id: { in: created.devices } } });
      await db.deviceModel.deleteMany({ where: { id: deviceModelId } });
      await db.provider.deleteMany({
        where: { id: { in: created.providers } },
      });
      await db.user.deleteMany({ where: { id: { in: created.users } } });
      await db.facility.deleteMany({
        where: { id: { in: created.facilities } },
      });
    } finally {
      await app?.close();
      redis?.disconnect();
    }
  });

  describe('GET /statistics', () => {
    it('serves the second call from the cache inside the TTL', async () => {
      const first = (await get('/statistics').expect(200)).body;

      await makeFacility();
      const real = await db.facility.count();
      expect(real).toBe(first.facilities + 1);

      const second = (await get('/statistics').expect(200)).body;
      expect(second).toEqual(first);
    });

    it('stores the value under stats:global', async () => {
      const body = (await get('/statistics').expect(200)).body;

      const stored = await redis.get(`${PREFIX}stats:global`);
      expect(JSON.parse(stored!)).toEqual(body);
      expect(await redis.ttl(`${PREFIX}stats:global`)).toBeGreaterThan(0);
    });

    it('shows the new count once the entry is gone', async () => {
      const first = (await get('/statistics').expect(200)).body;
      await makeFacility();
      await redis.del(`${PREFIX}stats:global`);

      const second = (await get('/statistics').expect(200)).body;
      expect(second.facilities).toBe(first.facilities + 1);
    });

    it('still answers 401 and 403 on a warm cache', async () => {
      await get('/statistics').expect(200);

      await http().get('/statistics').expect(401);
      await http()
        .get('/statistics')
        .set('Cookie', 'access-token=not.a.jwt')
        .expect(401);

      const patient = await createUserWithRole(
        app,
        db,
        'PATIENT',
        `${uniq('role')}@example.com`,
      );
      created.users.push(patient.id);
      const res = await get('/statistics', patient.cookie).expect(403);
      expect(res.body).toMatchObject({ type: 'forbidden-role' });
    });
  });

  describe('GET /patients/:id/stats', () => {
    it.each(RANGES)(
      'caches range=%s and serves the stored body inside the TTL',
      async (range) => {
        const patient = await makePatient();
        await addSession(patient, 3, 7);

        const first = (await get(statsUrl(patient.id, range)).expect(200)).body;
        await addSession(patient, 1, 5); // newer data the cache must not show
        const second = (await get(statsUrl(patient.id, range)).expect(200))
          .body;

        expect(second).toEqual(first);
        const stored = await redis.get(statsKey(patient.id, range));
        expect(JSON.parse(stored!)).toEqual(first);
        expect(await redis.ttl(statsKey(patient.id, range))).toBeGreaterThan(0);
      },
    );

    it('keeps one entry per range for the same patient', async () => {
      const patient = await makePatient();
      await addSession(patient, 2, 6);

      for (const range of RANGES) {
        const body = (await get(statsUrl(patient.id, range)).expect(200)).body;
        expect(body.range).toBe(range);
      }

      const keys = await redis.keys(`${PREFIX}stats:patient:${patient.id}:*`);
      expect(keys.sort()).toEqual(
        RANGES.map((range) => statsKey(patient.id, range)).sort(),
      );
      // A repeat read of each range still reports its own range.
      for (const range of RANGES) {
        const body = (await get(statsUrl(patient.id, range)).expect(200)).body;
        expect(body.range).toBe(range);
      }
    });

    it('keeps one entry per patient', async () => {
      const a = await makePatient();
      const b = await makePatient();
      await addSession(a, 2, 7);
      await addSession(b, 2, 3);

      const fromA = (await get(statsUrl(a.id, 'last')).expect(200)).body;
      const fromB = (await get(statsUrl(b.id, 'last')).expect(200)).body;

      expect(fromA.session.usageHours).toBe(7);
      expect(fromB.session.usageHours).toBe(3);
      expect(
        (await get(statsUrl(a.id, 'last')).expect(200)).body.session.usageHours,
      ).toBe(7);
    });

    it('shows new data once the entry is gone', async () => {
      const patient = await makePatient();
      await addSession(patient, 3, 7);
      await get(statsUrl(patient.id, 'last')).expect(200);
      await addSession(patient, 1, 5);
      await redis.del(statsKey(patient.id, 'last'));

      const body = (await get(statsUrl(patient.id, 'last')).expect(200)).body;
      expect(body.session.usageHours).toBe(5);
    });

    describe('access control', () => {
      let otherCookie: string;

      beforeAll(async () => {
        const session = await createUserWithRole(
          app,
          db,
          'PROVIDER',
          `${uniq('other')}@example.com`,
        );
        created.users.push(session.id);
        await makeProvider(await makeFacility(), session.id);
        otherCookie = session.cookie;
      });

      it('answers 404 for another facility and never a cached body', async () => {
        const patient = await makePatient();
        await addSession(patient, 2, 7);
        await get(statsUrl(patient.id, 'last')).expect(200); // warm the cache
        expect(await redis.exists(statsKey(patient.id, 'last'))).toBe(1);

        const res = await get(statsUrl(patient.id, 'last'), otherCookie).expect(
          404,
        );

        expect(res.body.session).toBeUndefined();
        expect(JSON.stringify(res.body)).not.toContain(patient.id);
      });

      it('writes nothing to the cache for a rejected caller', async () => {
        const patient = await makePatient();
        await addSession(patient, 2, 7);

        await get(statsUrl(patient.id, 'last'), otherCookie).expect(404);

        expect(await redis.keys(`${PREFIX}stats:patient:*`)).toEqual([]);
      });

      it('answers 401 without a cookie on a warm cache', async () => {
        const patient = await makePatient();
        await addSession(patient, 2, 7);
        await get(statsUrl(patient.id, 'last')).expect(200);

        await http().get(statsUrl(patient.id, 'last')).expect(401);
      });
    });
  });
});
