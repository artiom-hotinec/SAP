import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { writeFileSync } from 'node:fs';
import { stringify } from 'yaml';
import { AppModule } from './../src/app.module.js';

it('dumps schema', async () => {
  const m = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = m.createNestApplication();
  await app.init();
  const config = new DocumentBuilder()
    .setTitle('SAP')
    .setDescription('API documentation')
    .setVersion('1.0')
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  writeFileSync('../web/src/shared/api/schema.yaml', stringify(doc));
  await app.close();
});
