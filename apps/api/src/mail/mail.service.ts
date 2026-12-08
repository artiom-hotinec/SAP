import { Inject, Injectable, Logger } from '@nestjs/common';
import { Env } from '../config/env.validation.js';
import { ConfigService } from '@nestjs/config';
import type { Transporter } from 'nodemailer';

export const MAIL_TRANSPORT = 'MAIL_TRANSPORT';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private config: ConfigService<Env, true>,
    @Inject(MAIL_TRANSPORT) private transport: Pick<Transporter, 'sendMail'>,
  ) {}

  async send({
    to,
    subject,
    text,
    html,
  }: {
    to: string;
    subject: string;
    text?: string;
    html?: string;
  }) {
    const from = this.config.get('MAIL_FROM', { infer: true });
    try {
      await this.transport.sendMail({
        from,
        to,
        subject,
        text,
        html,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      this.logger.error(`Failed to send email${code ? ` (${code})` : ''}`);
      throw new MailSendError({ cause: error as Error });
    }
  }
}

export class MailSendError extends Error {
  constructor(options?: ErrorOptions) {
    super('Failed to send email', options);
    this.name = 'MailSendError';
  }
}
