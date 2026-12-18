import { Injectable, Logger } from '@nestjs/common';
import { MailService } from '../mail/mail.service.js';
import { twoFactorEnabledTemplate } from '../mail/templates/two-factor-enabled.js';
import { twoFactorDisabledTemplate } from '../mail/templates/two-factor-disabled.js';
import { recoveryCodeUsedTemplate } from '../mail/templates/recovery-code-used.js';

@Injectable()
export class TwoFactorNotifier {
  private readonly logger = new Logger(TwoFactorNotifier.name);

  constructor(private mailService: MailService) {}

  private async send(
    to: string,
    mail: { subject: string; text: string; html: string },
  ) {
    try {
      await this.mailService.send({ to, ...mail });
    } catch {
      this.logger.warn('two-factor-mail failed');
    }
  }

  enabled(to: string) {
    return this.send(to, twoFactorEnabledTemplate());
  }

  disabled(to: string) {
    return this.send(to, twoFactorDisabledTemplate());
  }

  recoveryCodeUsed(to: string, left: number) {
    return this.send(to, recoveryCodeUsedTemplate(left));
  }
}
