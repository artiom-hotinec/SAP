import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DbService } from '../../src/db/db.service.js';
import type { UserRole } from '../../src/generated/prisma/enums.js';
import { PasswordService } from '../../src/password/password.service.js';

/**
 * Creates a user straight in the database with a confirmed email, so specs
 * that only need a signed-in user can skip `POST /auth/register` (which now
 * sends a confirmation mail and does not sign in).
 *
 * `role` defaults to `PATIENT`, the schema default. Routes are guarded by
 * role, so a spec passes the role its routes allow.
 */
export async function createVerifiedUser(
  db: DbService,
  email: string,
  password: string,
  role: UserRole = 'PATIENT',
) {
  const passwords = new PasswordService();
  const salt = passwords.getSalt();

  return db.user.create({
    data: {
      email,
      salt,
      passwordHash: passwords.getHash(password, salt),
      emailVerifiedAt: new Date(),
      role,
    },
  });
}

/**
 * Creates a verified user with `role`, signs in through `POST /auth/login`
 * and returns its id (for cleanup) and the `access-token` cookie, ready for
 * `.set('Cookie', cookie)`.
 */
export async function createUserWithRole(
  app: INestApplication<App>,
  db: DbService,
  role: UserRole,
  email: string,
  password = 'Str0ngPassw0rd!',
) {
  const user = await createVerifiedUser(db, email, password, role);
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email, password })
    .expect(200);
  const cookie = ([] as string[])
    .concat(res.headers['set-cookie'] as unknown as string[])
    .find((c) => c.startsWith('access-token='))!
    .split(';')[0];

  return { id: user.id, cookie };
}
