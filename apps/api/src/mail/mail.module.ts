import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { Env } from '../config/env.validation.js';
import { MAIL_TRANSPORT, MailService } from './mail.service.js';

// The mail is sent inside the request, so a hung SMTP server must fail fast.
const CONNECTION_TIMEOUT_MS = 5_000;
const SOCKET_TIMEOUT_MS = 10_000;

@Module({
  providers: [
    MailService,
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const user = config.get('MAIL_USER', { infer: true });
        const pass = config.get('MAIL_PASSWORD', { infer: true });

        return nodemailer.createTransport({
          host: config.get('MAIL_HOST', { infer: true }),
          port: config.get('MAIL_PORT', { infer: true }),
          secure: config.get('MAIL_SECURE', { infer: true }),
          // Mailpit in dev needs no login.
          auth: user && pass ? { user, pass } : undefined,
          connectionTimeout: CONNECTION_TIMEOUT_MS,
          greetingTimeout: CONNECTION_TIMEOUT_MS,
          socketTimeout: SOCKET_TIMEOUT_MS,
        });
      },
    },
  ],
  exports: [MailService],
})
export class MailModule {}
