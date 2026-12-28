import { Injectable } from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { RedisService } from '../redis/redis.service.js';
import { ConfigService } from '@nestjs/config';
import { Env } from '../config/env.validation.js';

const STATS_KEY = 'stats:global';

@Injectable()
export class StatisticsService {
  constructor(
    private dbService: DbService,
    private redis: RedisService,
    private config: ConfigService<Env, true>,
  ) {}

  private async loadCount() {
    const [patientsCount, providersCount, facilitiesCount, devicesCount] =
      await Promise.all([
        this.dbService.patient.count(),
        this.dbService.provider.count(),
        this.dbService.facility.count(),
        this.dbService.device.count(),
      ]);

    return {
      patients: patientsCount,
      facilities: facilitiesCount,
      providers: providersCount,
      devices: devicesCount,
    };
  }

  getStatisticsByUserId() {
    return this.redis.cached(
      STATS_KEY,
      this.config.get('STATS_CACHE_TTL_SECONDS', { infer: true }),
      () => this.loadCount(),
    );
  }
}
