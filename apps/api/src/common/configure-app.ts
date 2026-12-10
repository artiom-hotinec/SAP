import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Env } from '../config/env.validation.js';

export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const hops = config.get('TRUST_PROXY_HOPS', { infer: true });
  app.set('trust proxy', hops);
}
