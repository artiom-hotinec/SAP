import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { generateSync } from 'otplib';
import { vi } from 'vitest';
import { FakeMailService } from './helpers/fake-mail.js';
import { createVerifiedUser } from './helpers/verified-user.js';
import { configureApp } from '../src/common/configure-app.js';
import type { DbService } from '../src/db/db.service.js';

/**
 * E2E contract for the two-factor management routes (written first, TDD).
 *
 * All routes are `POST`, under `/auth/2fa`, behind `AuthGuard`, and answer
 * 200 on success:
 *
 *   setup           { password }        -> { otpauthUri, secret, qrDataUrl }
 *   enable          { code }            -> { recoveryCodes: string[10] }
 *   disable         { password, code }  -> empty body
 *   recovery-codes  { password, code }  -> { recoveryCodes: string[10] }
 *
 * Rules the tests pin down (the plan leaves some open, see each `it`):
 * - No session: 401 on every route. A missing field or a field of the wrong
 *   type: 400.
 * - `setup` checks the password (401), then refuses when 2FA is on (409
 *   `two-factor-already-enabled`). Calling it again before `enable` replaces
 *   the unconfirmed secret.
 * - `enable` with a wrong code, or without a `setup`: 400 `invalid-code`;
 *   2FA stays off.
 * - `disable` and `recovery-codes` check the password first (401), then the
 *   code (401). A wrong password never uses up a code. `disable` also takes a
 *   recovery code; `recovery-codes` takes a TOTP code only (plan decision 7).
 * - A TOTP code works once (replay protection), so a code used for `enable`
 *   is rejected on the next route; the tests use the next time step.
 * - Throttling: every route counts per signed-in user, whatever the client
 *   address; past the limit it answers 429 `too-many-requests` with
 *   `Retry-After`, even for the right password. The limit itself is not
 *   hard-coded: the spec sends requests until the first 429.
 *
 * Each describe builds its own app, because ConfigModule validates when
 * `app.module.js` is imported: the env is set first and the module graph is
 * loaded fresh (`vi.resetModules`). The throttling-off app runs the functional
 * tests (they call a route several times per user); the throttling-on app runs
 * the 429 tests, with an own client address (`X-Forwarded-For`) per request
 * series. Every user the spec creates is deleted afterwards.
 */

const PASSWORD = 'Str0ngPassw0rd!';
const WRONG_PASSWORD = 'Wr0ngPassw0rd!';
/** More requests than any 2FA limit; "never throttled" and "until 429" loops send up to this many. */
const MANY = 40;

const SETUP = '/auth/2fa/setup';
const ENABLE = '/auth/2fa/enable';
const DISABLE = '/auth/2fa/disable';
const RECOVERY = '/auth/2fa/recovery-codes';

const RECOVERY_CODE = /^[a-z0-9]{5}-[a-z0-9]{5}$/;
const BASE32 = /^[A-Z2-7]+=*$/;
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const ENV_KEYS = [
  'THROTTLE_ENABLED',
  'THROTTLE_LIMIT_MULTIPLIER',
  'TRUST_PROXY_HOPS',
] as const;
const savedEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

let counter = 0;
let ipCounter = 0;
const uniqueEmail = () =>
  `two-factor-http.${Date.now()}.${counter++}@example.com`;
/** A client address no other request has used (198.18.0.0/15 is reserved for benchmarking). */
const uniqueIp = () => {
  const n = ipCounter++;
  return `198.18.${Math.floor(n / 250) % 256}.${(n % 250) + 1}`;
};

/** The code an authenticator app shows `steps` steps from now (0 = current). */
const codeAt = (secret: string, steps = 0) =>
  generateSync({ secret, epoch: Date.now() / 1000 + steps * 30 });

/** A 6-digit code that is not valid in the accepted window. */
const wrongCode = (secret: string) => {
  const valid = [-1, 0, 1].map((steps) => codeAt(secret, steps));
  return ['000000', '111111', '222222'].find((c) => !valid.includes(c))!;
};

async function createApp(env: { THROTTLE_ENABLED: 'true' | 'false' }) {
  process.env.THROTTLE_ENABLED = env.THROTTLE_ENABLED;
  process.env.THROTTLE_LIMIT_MULTIPLIER = '1';
  process.env.TRUST_PROXY_HOPS = '1';
  vi.resetModules();

  const { AppModule } = await import('../src/app.module.js');
  const { MailService } = await import('../src/mail/mail.service.js');
  const { DbService } = await import('../src/db/db.service.js');

  const mail = new FakeMailService();
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(MailService)
    .useValue(mail)
    .compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureApp(app);
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
  await app.init();

  return { app, db: app.get<DbService>(DbService), mail };
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
}

type Session = {
  id: string;
  email: string;
  cookie: string;
  /** The `refresh-token` cookie of the same login. */
  refresh: string;
};

/** Creates a confirmed user and signs it in; `ip` is the client address of the login. */
async function createSession(
  app: NestExpressApplication,
  db: DbService,
  ip?: string,
): Promise<Session> {
  const email = uniqueEmail();
  const user = await createVerifiedUser(db, email, PASSWORD);
  const req = request(app.getHttpServer()).post('/auth/login');
  if (ip) req.set('X-Forwarded-For', ip);
  const res = await req.send({ email, password: PASSWORD }).expect(200);
  const cookies = ([] as string[]).concat(
    res.headers['set-cookie'] as unknown as string[],
  );
  const pick = (name: string) =>
    cookies.find((c) => c.startsWith(`${name}=`))!.split(';')[0];

  return {
    id: user.id,
    email,
    cookie: pick('access-token'),
    refresh: pick('refresh-token'),
  };
}

describe('Two-factor management routes (e2e)', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let mail: FakeMailService;
  const createdIds: string[] = [];

  const post = (path: string, session: Session | null, body: object = {}) => {
    const req = request(app.getHttpServer()).post(path);
    if (session) req.set('Cookie', session.cookie);
    return req.send(body);
  };

  const newSession = async () => {
    const session = await createSession(app, db);
    createdIds.push(session.id);
    return session;
  };

  const setup = async (session: Session) => {
    const res = await post(SETUP, session, { password: PASSWORD }).expect(200);
    return res.body as {
      otpauthUri: string;
      secret: string;
      qrDataUrl: string;
    };
  };

  /**
   * Sets 2FA up and turns it on with the current code. That step is used up,
   * so the next TOTP call in a test uses `codeAt(secret, 1)`.
   */
  const enable = async (session: Session) => {
    const { secret } = await setup(session);
    const res = await post(ENABLE, session, { code: codeAt(secret) }).expect(
      200,
    );
    return { secret, recoveryCodes: res.body.recoveryCodes as string[] };
  };

  const totpRow = (userId: string) =>
    db.userTotp.findUnique({ where: { userId } });
  const isEnabled = async (userId: string) =>
    Boolean((await totpRow(userId))?.confirmedAt);
  const recoveryRows = (userId: string) =>
    db.recoveryCode.findMany({ where: { userId } });
  const unusedRecoveryCodes = (userId: string) =>
    db.recoveryCode.count({ where: { userId, usedAt: null } });

  beforeAll(async () => {
    ({ app, db, mail } = await createApp({ THROTTLE_ENABLED: 'false' }));
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: createdIds } } });
    await app.close();
    restoreEnv();
  });

  describe('security mails', () => {
    const mailsTo = (session: Session) =>
      mail.sent.filter((m) => m.to === session.email);

    it('mails the user once when 2FA is turned on', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      await post(ENABLE, session, { code: codeAt(secret) }).expect(200);

      const sent = mailsTo(session);
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toMatch(/is on/i);
    });

    it('mails nothing for a setup or a wrong enable code', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      await post(ENABLE, session, { code: wrongCode(secret) }).expect(400);

      expect(mailsTo(session)).toHaveLength(0);
    });

    it('mails the user once when 2FA is turned off', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      mail.clear();

      await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      const sent = mailsTo(session);
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toMatch(/is off/i);
    });

    it('mails nothing when disable is refused', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      mail.clear();

      await post(DISABLE, session, {
        password: WRONG_PASSWORD,
        code: codeAt(secret, 1),
      }).expect(401);
      await post(DISABLE, session, {
        password: PASSWORD,
        code: wrongCode(secret),
      }).expect(401);

      expect(mailsTo(session)).toHaveLength(0);
    });

    it('mails nothing for new recovery codes', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      mail.clear();

      await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      expect(mailsTo(session)).toHaveLength(0);
    });

    it('still answers 200 and turns 2FA on when the mail fails', async () => {
      const session = await newSession();
      const { secret } = await setup(session);
      mail.failNext();

      const res = await post(ENABLE, session, { code: codeAt(secret) });

      expect(res.status).toBe(200);
      expect(res.body.recoveryCodes).toHaveLength(10);
      expect(await isEnabled(session.id)).toBe(true);
    });

    it('still answers 200 and turns 2FA off when the mail fails', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      mail.failNext();

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      });

      expect(res.status).toBe(200);
      expect(await isEnabled(session.id)).toBe(false);
    });
  });

  describe('other sessions', () => {
    /** A second login of the same user: its own refresh family. */
    const signInAgain = async (session: Session): Promise<Session> => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: session.email, password: PASSWORD })
        .expect(200);
      const cookies = ([] as string[]).concat(
        res.headers['set-cookie'] as unknown as string[],
      );
      const pick = (name: string) =>
        cookies.find((c) => c.startsWith(`${name}=`))!.split(';')[0];
      return {
        ...session,
        cookie: pick('access-token'),
        refresh: pick('refresh-token'),
      };
    };

    const refresh = (session: Session) =>
      request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', session.refresh);

    /** The access and the refresh cookie, as the browser sends them to `/api/auth/*`. */
    const withRefresh = (path: string, session: Session, body: object) =>
      request(app.getHttpServer())
        .post(path)
        .set('Cookie', [session.cookie, session.refresh])
        .send(body);

    /**
     * Two signed-in sessions of one user with 2FA on. The second session signs
     * in first: with 2FA on, a login needs the code and is a different flow.
     */
    const twoSessions = async () => {
      const a = await newSession();
      const b = await signInAgain(a);
      const { secret } = await enable(a);
      return { a, b, secret };
    };

    it('disable keeps the current session and signs the others out', async () => {
      const { a, b, secret } = await twoSessions();

      await withRefresh(DISABLE, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await refresh(a).expect(200);
      await refresh(b).expect(401);
    });

    it('recovery-codes keeps the current session and signs the others out', async () => {
      const { a, b, secret } = await twoSessions();

      await withRefresh(RECOVERY, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await refresh(a).expect(200);
      await refresh(b).expect(401);
    });

    it('disable without a refresh cookie signs every session out', async () => {
      const { a, b, secret } = await twoSessions();

      await post(DISABLE, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await refresh(a).expect(401);
      await refresh(b).expect(401);
    });

    it('recovery-codes without a refresh cookie signs every session out', async () => {
      const { a, b, secret } = await twoSessions();

      await post(RECOVERY, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await refresh(a).expect(401);
      await refresh(b).expect(401);
    });

    it('a refused disable or recovery-codes signs nobody out', async () => {
      const { a, b, secret } = await twoSessions();

      for (const path of [DISABLE, RECOVERY]) {
        await withRefresh(path, a, {
          password: WRONG_PASSWORD,
          code: codeAt(secret, 1),
        }).expect(401);
        await withRefresh(path, a, {
          password: PASSWORD,
          code: wrongCode(secret),
        }).expect(401);
      }

      await refresh(b).expect(200);
      await refresh(a).expect(200);
    });

    it('setup and enable sign nobody out', async () => {
      const a = await newSession();
      const b = await signInAgain(a);

      const { secret } = await withRefresh(SETUP, a, { password: PASSWORD })
        .expect(200)
        .then((res) => res.body as { secret: string });
      await withRefresh(ENABLE, a, { code: codeAt(secret) }).expect(200);

      await refresh(b).expect(200);
      await refresh(a).expect(200);
    });

    it('keeps the access token of the current session working', async () => {
      const { a, secret } = await twoSessions();

      await withRefresh(DISABLE, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await request(app.getHttpServer())
        .get('/user')
        .set('Cookie', a.cookie)
        .expect(200);
    });

    it("does not sign out another user's sessions", async () => {
      const { a, secret } = await twoSessions();
      const other = await newSession();

      await withRefresh(DISABLE, a, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      await refresh(other).expect(200);
    });
  });

  describe('without a session', () => {
    it.each([
      ['setup', SETUP, { password: PASSWORD }],
      ['enable', ENABLE, { code: '123456' }],
      ['disable', DISABLE, { password: PASSWORD, code: '123456' }],
      ['recovery-codes', RECOVERY, { password: PASSWORD, code: '123456' }],
    ])('answers 401 on %s', async (_name, path, body) => {
      await post(path, null, body).expect(401);
    });

    it('answers 401 for a cookie that is not a valid token', async () => {
      const res = await request(app.getHttpServer())
        .post(SETUP)
        .set('Cookie', 'access-token=not.a.token')
        .send({ password: PASSWORD });

      expect(res.status).toBe(401);
    });

    it('creates nothing when the request has no session', async () => {
      const before = await db.userTotp.count();

      await post(SETUP, null, { password: PASSWORD }).expect(401);

      expect(await db.userTotp.count()).toBe(before);
    });
  });

  describe('invalid bodies', () => {
    it.each([
      ['setup without a password', SETUP, {}],
      ['setup with an empty password', SETUP, { password: '' }],
      ['setup with a number as password', SETUP, { password: 12345678 }],
      ['enable without a code', ENABLE, {}],
      ['enable with an empty code', ENABLE, { code: '' }],
      ['enable with a number as code', ENABLE, { code: 123456 }],
      ['disable without a code', DISABLE, { password: PASSWORD }],
      ['disable without a password', DISABLE, { code: '123456' }],
      ['recovery-codes without a code', RECOVERY, { password: PASSWORD }],
      ['recovery-codes without a password', RECOVERY, { code: '123456' }],
    ])('answers 400 for %s', async (_name, path, body) => {
      const session = await newSession();

      await post(path, session, body).expect(400);
    });

    it('ignores fields it does not know', async () => {
      const session = await newSession();

      const res = await post(SETUP, session, {
        password: PASSWORD,
        userId: 'someone-else',
        confirmedAt: '2020-01-01',
      });

      expect(res.status).toBe(200);
      expect(await totpRow(session.id)).toMatchObject({ confirmedAt: null });
    });
  });

  describe('POST /auth/2fa/setup', () => {
    it('returns the otpauth URI, the secret and a QR code', async () => {
      const session = await newSession();

      const res = await post(SETUP, session, { password: PASSWORD });

      expect(res.status).toBe(200);
      const { otpauthUri, secret, qrDataUrl } = res.body;
      expect(Object.keys(res.body).sort()).toEqual([
        'otpauthUri',
        'qrDataUrl',
        'secret',
      ]);
      expect(secret).toMatch(BASE32);
      expect(secret.length).toBeGreaterThanOrEqual(26); // 160 bits in base32 is 32 characters
      const uri = new URL(otpauthUri);
      expect(uri.protocol).toBe('otpauth:');
      expect(uri.host).toBe('totp');
      expect(decodeURIComponent(uri.pathname)).toContain(session.email);
      expect(uri.searchParams.get('secret')).toBe(secret);
      expect(uri.searchParams.get('issuer')).toBe('SAP');
      expect(qrDataUrl).toMatch(/^data:image\/png;base64,/);
      const png = Buffer.from(qrDataUrl.split(',')[1], 'base64');
      expect(png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    });

    it('gives a secret that an authenticator app can use to enable 2FA', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      const res = await post(ENABLE, session, { code: codeAt(secret) });

      expect(res.status).toBe(200);
    });

    it('stores the secret encrypted and leaves 2FA off', async () => {
      const session = await newSession();

      const { secret } = await setup(session);

      const row = await totpRow(session.id);
      expect(row?.confirmedAt).toBeNull();
      expect(row?.secretEnc.startsWith('v1:')).toBe(true);
      expect(row?.secretEnc).not.toContain(secret);
    });

    it('answers 401 for a wrong password and stores nothing', async () => {
      const session = await newSession();

      const res = await post(SETUP, session, { password: WRONG_PASSWORD });

      expect(res.status).toBe(401);
      expect(res.body.secret).toBeUndefined();
      expect(await totpRow(session.id)).toBeNull();
    });

    it('replaces an unconfirmed secret when called again', async () => {
      const session = await newSession();
      const first = await setup(session);

      const second = await setup(session);

      expect(second.secret).not.toBe(first.secret);
      await post(ENABLE, session, { code: wrongCode(second.secret) }).expect(
        400,
      );
      // the first secret's code no longer works, the second one's does
      const old = await post(ENABLE, session, { code: codeAt(first.secret) });
      expect(old.status).toBe(400);
      await post(ENABLE, session, { code: codeAt(second.secret) }).expect(200);
    });

    it('answers 409 when 2FA is already on and keeps the stored secret', async () => {
      const session = await newSession();
      await enable(session);
      const before = await totpRow(session.id);

      const res = await post(SETUP, session, { password: PASSWORD });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ type: 'two-factor-already-enabled' });
      expect(res.body.secret).toBeUndefined();
      expect((await totpRow(session.id))?.secretEnc).toBe(before?.secretEnc);
      expect(await isEnabled(session.id)).toBe(true);
    });

    it('checks the password before it says 2FA is on', async () => {
      const session = await newSession();
      await enable(session);

      const res = await post(SETUP, session, { password: WRONG_PASSWORD });

      expect(res.status).toBe(401);
    });

    it('works for each user on their own', async () => {
      const first = await newSession();
      const second = await newSession();

      const a = await setup(first);
      const b = await setup(second);

      expect(a.secret).not.toBe(b.secret);
      expect((await totpRow(first.id))?.id).not.toBe(
        (await totpRow(second.id))?.id,
      );
    });
  });

  describe('POST /auth/2fa/enable', () => {
    it('answers 400 for a wrong code and leaves 2FA off', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      const res = await post(ENABLE, session, { code: wrongCode(secret) });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ type: 'invalid-code' });
      expect(res.body.recoveryCodes).toBeUndefined();
      expect(await isEnabled(session.id)).toBe(false);
      expect(await recoveryRows(session.id)).toHaveLength(0);
    });

    it('answers 400 when setup was never called', async () => {
      const session = await newSession();

      const res = await post(ENABLE, session, { code: '123456' });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ type: 'invalid-code' });
      expect(await totpRow(session.id)).toBeNull();
    });

    it('answers 400 for a code that is not 6 digits', async () => {
      const session = await newSession();
      await setup(session);

      for (const code of ['12345', '1234567', 'abcdef', '12 34 56']) {
        const res = await post(ENABLE, session, { code });
        expect(res.status).toBe(400);
      }
      expect(await isEnabled(session.id)).toBe(false);
    });

    it('still accepts the right code after a wrong one', async () => {
      const session = await newSession();
      const { secret } = await setup(session);
      await post(ENABLE, session, { code: wrongCode(secret) }).expect(400);

      await post(ENABLE, session, { code: codeAt(secret) }).expect(200);

      expect(await isEnabled(session.id)).toBe(true);
    });

    it('returns 10 distinct recovery codes in the xxxxx-xxxxx format', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      const res = await post(ENABLE, session, { code: codeAt(secret) });

      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(['recoveryCodes']);
      const codes: string[] = res.body.recoveryCodes;
      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);
      codes.forEach((code) => expect(code).toMatch(RECOVERY_CODE));
    });

    it('turns 2FA on and stores only hashes of the recovery codes', async () => {
      const session = await newSession();

      const { recoveryCodes } = await enable(session);

      expect(await isEnabled(session.id)).toBe(true);
      const rows = await recoveryRows(session.id);
      expect(rows).toHaveLength(10);
      const stored = JSON.stringify(rows);
      recoveryCodes.forEach((code) => {
        expect(stored).not.toContain(code);
        expect(stored).not.toContain(code.replace('-', ''));
      });
    });

    it('accepts the code of the adjacent time steps', async () => {
      const early = await newSession();
      const late = await newSession();
      const a = await setup(early);
      const b = await setup(late);

      await post(ENABLE, early, { code: codeAt(a.secret, -1) }).expect(200);
      await post(ENABLE, late, { code: codeAt(b.secret, 1) }).expect(200);
    });

    it('rejects a code from 2 steps away', async () => {
      const session = await newSession();
      const { secret } = await setup(session);

      await post(ENABLE, session, { code: codeAt(secret, 2) }).expect(400);
      await post(ENABLE, session, { code: codeAt(secret, -2) }).expect(400);

      expect(await isEnabled(session.id)).toBe(false);
    });

    it('does not enable twice and keeps the first set of recovery codes', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      const before = (await recoveryRows(session.id))
        .map((row) => row.codeHash)
        .sort();

      const res = await post(ENABLE, session, { code: codeAt(secret, 1) });

      expect(res.status).toBe(400);
      expect(res.body.recoveryCodes).toBeUndefined();
      const after = (await recoveryRows(session.id))
        .map((row) => row.codeHash)
        .sort();
      expect(after).toEqual(before);
    });

    it("does not use another user's setup", async () => {
      const owner = await newSession();
      const other = await newSession();
      const { secret } = await setup(owner);

      const res = await post(ENABLE, other, { code: codeAt(secret) });

      expect(res.status).toBe(400);
      expect(await isEnabled(owner.id)).toBe(false);
      expect(await isEnabled(other.id)).toBe(false);
    });
  });

  describe('POST /auth/2fa/disable', () => {
    it('turns 2FA off with the password and a valid code', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      });

      expect(res.status).toBe(200);
      expect(await totpRow(session.id)).toBeNull();
      expect(await recoveryRows(session.id)).toHaveLength(0);
    });

    it('answers 401 for a wrong password and keeps 2FA on', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(DISABLE, session, {
        password: WRONG_PASSWORD,
        code: codeAt(secret, 1),
      });

      expect(res.status).toBe(401);
      expect(await isEnabled(session.id)).toBe(true);
      expect(await unusedRecoveryCodes(session.id)).toBe(10);
    });

    it('answers 401 for a wrong code and keeps 2FA on', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: wrongCode(secret),
      });

      expect(res.status).toBe(401);
      expect(await isEnabled(session.id)).toBe(true);
    });

    it('needs both: the right password alone does not disable', async () => {
      const session = await newSession();
      await enable(session);

      await post(DISABLE, session, { password: PASSWORD }).expect(400);

      expect(await isEnabled(session.id)).toBe(true);
    });

    it('does not use up the code when the password is wrong', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      const code = codeAt(secret, 1);
      await post(DISABLE, session, {
        password: WRONG_PASSWORD,
        code,
      }).expect(401);

      const res = await post(DISABLE, session, { password: PASSWORD, code });

      expect(res.status).toBe(200);
    });

    it('rejects the code that was used to enable (a code works once)', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(secret),
      });

      expect(res.status).toBe(401);
      expect(await isEnabled(session.id)).toBe(true);
    });

    it('accepts a recovery code instead of a TOTP code', async () => {
      const session = await newSession();
      const { recoveryCodes } = await enable(session);

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: recoveryCodes[0],
      });

      expect(res.status).toBe(200);
      expect(await totpRow(session.id)).toBeNull();
      expect(await recoveryRows(session.id)).toHaveLength(0);
    });

    it('accepts a recovery code in capitals, with spaces or without the dash', async () => {
      for (const format of [
        (code: string) => code.toUpperCase(),
        (code: string) => code.replace('-', ' '),
        (code: string) => code.replace('-', ''),
      ]) {
        const session = await newSession();
        const { recoveryCodes } = await enable(session);

        const res = await post(DISABLE, session, {
          password: PASSWORD,
          code: format(recoveryCodes[3]),
        });

        expect(res.status).toBe(200);
      }
    });

    it('does not use up a recovery code when the password is wrong', async () => {
      const session = await newSession();
      const { recoveryCodes } = await enable(session);

      await post(DISABLE, session, {
        password: WRONG_PASSWORD,
        code: recoveryCodes[0],
      }).expect(401);

      expect(await unusedRecoveryCodes(session.id)).toBe(10);
      await post(DISABLE, session, {
        password: PASSWORD,
        code: recoveryCodes[0],
      }).expect(200);
    });

    it("rejects another user's recovery code", async () => {
      const owner = await newSession();
      const other = await newSession();
      await enable(owner);
      const { recoveryCodes } = await enable(other);

      const res = await post(DISABLE, owner, {
        password: PASSWORD,
        code: recoveryCodes[0],
      });

      expect(res.status).toBe(401);
      expect(await isEnabled(owner.id)).toBe(true);
      expect(await unusedRecoveryCodes(other.id)).toBe(10);
    });

    it('answers 401 when 2FA is off', async () => {
      const session = await newSession();

      const res = await post(DISABLE, session, {
        password: PASSWORD,
        code: '123456',
      });

      expect(res.status).toBe(401);
    });

    it('lets the user set 2FA up again with a new secret afterwards', async () => {
      const session = await newSession();
      const first = await enable(session);
      await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(first.secret, 1),
      }).expect(200);

      const second = await setup(session);

      expect(second.secret).not.toBe(first.secret);
      await post(ENABLE, session, { code: codeAt(second.secret) }).expect(200);
    });

    it('leaves other users alone', async () => {
      const session = await newSession();
      const other = await newSession();
      const { secret } = await enable(session);
      await enable(other);

      await post(DISABLE, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      expect(await isEnabled(other.id)).toBe(true);
      expect(await unusedRecoveryCodes(other.id)).toBe(10);
    });
  });

  describe('POST /auth/2fa/recovery-codes', () => {
    it('returns 10 new distinct codes in the expected format', async () => {
      const session = await newSession();
      const { secret, recoveryCodes } = await enable(session);

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      });

      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(['recoveryCodes']);
      const codes: string[] = res.body.recoveryCodes;
      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);
      codes.forEach((code) => expect(code).toMatch(RECOVERY_CODE));
      codes.forEach((code) => expect(recoveryCodes).not.toContain(code));
    });

    it('invalidates every old code and makes the new ones work', async () => {
      const session = await newSession();
      const { secret, recoveryCodes: oldCodes } = await enable(session);
      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);
      const newCodes: string[] = res.body.recoveryCodes;

      for (const code of oldCodes) {
        const attempt = await post(DISABLE, session, {
          password: PASSWORD,
          code,
        });
        expect(attempt.status).toBe(401);
      }
      expect(await isEnabled(session.id)).toBe(true);
      await post(DISABLE, session, {
        password: PASSWORD,
        code: newCodes[0],
      }).expect(200);
    });

    it('leaves exactly 10 unused stored codes, none of them in clear', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      expect(await recoveryRows(session.id)).toHaveLength(10);
      expect(await unusedRecoveryCodes(session.id)).toBe(10);
      const stored = JSON.stringify(await recoveryRows(session.id));
      (res.body.recoveryCodes as string[]).forEach((code) =>
        expect(stored).not.toContain(code),
      );
    });

    it('keeps 2FA on', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      expect(await isEnabled(session.id)).toBe(true);
    });

    it('answers 401 for a wrong password and keeps the old codes', async () => {
      const session = await newSession();
      const { secret, recoveryCodes } = await enable(session);
      const before = (await recoveryRows(session.id)).map((r) => r.codeHash);

      const res = await post(RECOVERY, session, {
        password: WRONG_PASSWORD,
        code: codeAt(secret, 1),
      });

      expect(res.status).toBe(401);
      expect(res.body.recoveryCodes).toBeUndefined();
      expect(
        (await recoveryRows(session.id)).map((r) => r.codeHash).sort(),
      ).toEqual(before.sort());
      await post(DISABLE, session, {
        password: PASSWORD,
        code: recoveryCodes[0],
      }).expect(200);
    });

    it('answers 401 for a wrong code and keeps the old codes', async () => {
      const session = await newSession();
      const { secret } = await enable(session);
      const before = (await recoveryRows(session.id)).map((r) => r.codeHash);

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: wrongCode(secret),
      });

      expect(res.status).toBe(401);
      expect(
        (await recoveryRows(session.id)).map((r) => r.codeHash).sort(),
      ).toEqual(before.sort());
    });

    it('does not take a recovery code instead of a TOTP code, and does not use it up', async () => {
      const session = await newSession();
      const { recoveryCodes } = await enable(session);

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: recoveryCodes[0],
      });

      expect(res.status).toBe(401);
      expect(await unusedRecoveryCodes(session.id)).toBe(10);
    });

    it('rejects the code that was used to enable (a code works once)', async () => {
      const session = await newSession();
      const { secret } = await enable(session);

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret),
      });

      expect(res.status).toBe(401);
    });

    it('answers 401 when 2FA is off and creates no codes', async () => {
      const session = await newSession();

      const res = await post(RECOVERY, session, {
        password: PASSWORD,
        code: '123456',
      });

      expect(res.status).toBe(401);
      expect(await recoveryRows(session.id)).toHaveLength(0);
    });

    it('does not touch the codes of other users', async () => {
      const session = await newSession();
      const other = await newSession();
      const { secret } = await enable(session);
      const { recoveryCodes } = await enable(other);

      await post(RECOVERY, session, {
        password: PASSWORD,
        code: codeAt(secret, 1),
      }).expect(200);

      expect(await unusedRecoveryCodes(other.id)).toBe(10);
      await post(DISABLE, other, {
        password: PASSWORD,
        code: recoveryCodes[0],
      }).expect(200);
    });
  });
});

describe('Two-factor routes with throttling (e2e)', () => {
  let app: NestExpressApplication;
  let db: DbService;
  const createdIds: string[] = [];

  const post = (
    path: string,
    session: Session,
    ip: string,
    body: object = {},
  ) =>
    request(app.getHttpServer())
      .post(path)
      .set('Cookie', session.cookie)
      .set('X-Forwarded-For', ip)
      .send(body);

  const newSession = async () => {
    const session = await createSession(app, db, uniqueIp());
    createdIds.push(session.id);
    return session;
  };

  /** One wrong attempt per route: wrong password, or a code that cannot match. */
  const ROUTES = [
    { name: 'setup', path: SETUP, body: { password: WRONG_PASSWORD } },
    { name: 'enable', path: ENABLE, body: { code: '000000' } },
    {
      name: 'disable',
      path: DISABLE,
      body: { password: WRONG_PASSWORD, code: '000000' },
    },
    {
      name: 'recovery-codes',
      path: RECOVERY,
      body: { password: WRONG_PASSWORD, code: '000000' },
    },
  ];

  /** Sends wrong attempts until the first 429; returns it and how many went through. */
  const attemptUntilThrottled = async (
    route: (typeof ROUTES)[number],
    session: Session,
    ip: string,
  ) => {
    for (let allowed = 0; allowed < MANY; allowed++) {
      const res = await post(route.path, session, ip, route.body);
      if (res.status === 429) return { res, allowed };
      expect([400, 401]).toContain(res.status);
    }
    throw new Error(`${route.name} was never throttled in ${MANY} requests`);
  };

  beforeAll(async () => {
    ({ app, db } = await createApp({ THROTTLE_ENABLED: 'true' }));
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { id: { in: createdIds } } });
    await app.close();
    restoreEnv();
  });

  it.each(ROUTES.map((route) => [route.name, route] as const))(
    'throttles wrong attempts on %s: 429 with Retry-After',
    async (_name, route) => {
      const session = await newSession();

      const { res, allowed } = await attemptUntilThrottled(
        route,
        session,
        uniqueIp(),
      );

      expect(allowed).toBeGreaterThanOrEqual(1);
      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({ type: 'too-many-requests' });
      const retryAfter = Number(res.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(60);
    },
  );

  it('counts per user, not per client address', async () => {
    const session = await newSession();
    const route = ROUTES[0];
    await attemptUntilThrottled(route, session, uniqueIp());

    const res = await post(route.path, session, uniqueIp(), route.body);

    expect(res.status).toBe(429);
  });

  it('does not throttle another user on the same client address', async () => {
    const throttled = await newSession();
    const other = await newSession();
    const ip = uniqueIp();
    const route = ROUTES[0];
    await attemptUntilThrottled(route, throttled, ip);

    const res = await post(route.path, other, ip, route.body);

    expect(res.status).toBe(401);
  });

  it('answers 429 even when the password is right, and changes nothing', async () => {
    const session = await newSession();
    const ip = uniqueIp();
    await attemptUntilThrottled(ROUTES[0], session, ip);

    const res = await post(SETUP, session, ip, { password: PASSWORD });

    expect(res.status).toBe(429);
    expect(res.body.secret).toBeUndefined();
    expect(
      await db.userTotp.findUnique({ where: { userId: session.id } }),
    ).toBeNull();
  });

  it('does not let a throttled user turn 2FA off with a valid code', async () => {
    const session = await newSession();
    const ip = uniqueIp();
    const setupRes = await post(SETUP, session, ip, {
      password: PASSWORD,
    }).expect(200);
    const secret: string = setupRes.body.secret;
    await post(ENABLE, session, ip, { code: codeAt(secret) }).expect(200);
    await attemptUntilThrottled(ROUTES[2], session, ip);

    const res = await post(DISABLE, session, ip, {
      password: PASSWORD,
      code: codeAt(secret, 1),
    });

    expect(res.status).toBe(429);
    const row = await db.userTotp.findUnique({ where: { userId: session.id } });
    expect(row?.confirmedAt).not.toBeNull();
  });

  it('lets a user who stays under the limit work normally', async () => {
    const session = await newSession();
    const ip = uniqueIp();

    const res = await post(SETUP, session, ip, { password: PASSWORD });

    expect(res.status).toBe(200);
  });
});
