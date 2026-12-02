import type { GetSessionInfoDto } from '../auth/dto.js';

declare global {
  namespace Express {
    interface Request {
      session?: GetSessionInfoDto;
    }
  }
}

export {};
