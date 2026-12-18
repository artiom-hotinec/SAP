import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { PasswordService } from '../password/password.service.js';

@Injectable()
export class ReauthService {
  constructor(
    private db: DbService,
    private passwordService: PasswordService,
  ) {}

  async assertPassword(userId: string, password: string) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, salt: true },
    });

    if (
      !user ||
      !this.passwordService.verifyPassword(
        password,
        user.passwordHash,
        user.salt,
      )
    ) {
      throw new UnauthorizedException();
    }
  }
}
