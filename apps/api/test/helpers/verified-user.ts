import { DbService } from '../../src/db/db.service.js';
import { PasswordService } from '../../src/password/password.service.js';

/**
 * Creates a user straight in the database with a confirmed email, so specs
 * that only need a signed-in user can skip `POST /auth/register` (which now
 * sends a confirmation mail and does not sign in).
 */
export async function createVerifiedUser(
  db: DbService,
  email: string,
  password: string,
) {
  const passwords = new PasswordService();
  const salt = passwords.getSalt();

  return db.user.create({
    data: {
      email,
      salt,
      passwordHash: passwords.getHash(password, salt),
      emailVerifiedAt: new Date(),
    },
  });
}
