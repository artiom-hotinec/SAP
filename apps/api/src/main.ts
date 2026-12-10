import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { ConfigService } from '@nestjs/config';
import { Env } from './config/env.validation.js';
import { AppLogger, resolveLogLevels } from './common/logger/app.logger.js';
import { configureApp } from './common/configure-app.js';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  configureApp(app);

  const config = new DocumentBuilder()
    .setTitle('SAP')
    .setDescription('API documentation')
    .setVersion('1.0')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api/docs', app, document, {
    yamlDocumentUrl: 'api/docs-yaml',
  });

  app.use(cookieParser());

  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));

  const env = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen(env.get('PORT', { infer: true }));

  app.useLogger(
    new AppLogger({
      json: process.env.NODE_ENV === 'production',
      logLevels: resolveLogLevels(env.get('LOG_LEVEL', { infer: true })),
    }),
  );
}
await bootstrap();
