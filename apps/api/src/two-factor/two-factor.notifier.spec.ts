import { Logger } from '@nestjs/common';
import { vi, type MockInstance } from 'vitest';
import type { MailService } from '../mail/mail.service.js';
import { twoFactorDisabledTemplate } from '../mail/templates/two-factor-disabled.js';
import { twoFactorEnabledTemplate } from '../mail/templates/two-factor-enabled.js';
import { TwoFactorNotifier } from './two-factor.notifier.js';

const TO = 'someone@example.com';
const SECRET_ERROR = 'smtp exploded for someone@example.com';

describe('TwoFactorNotifier', () => {
  let send: ReturnType<typeof vi.fn>;
  let notifier: TwoFactorNotifier;
  let warn: MockInstance<Logger['warn']>;

  beforeEach(() => {
    send = vi.fn().mockResolvedValue(undefined);
    notifier = new TwoFactorNotifier({ send } as unknown as MailService);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('enabled', () => {
    it('sends the "enabled" mail once, to the given address', async () => {
      await notifier.enabled(TO);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith({
        to: TO,
        ...twoFactorEnabledTemplate(),
      });
    });

    it('logs nothing when the mail is sent', async () => {
      await notifier.enabled(TO);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('disabled', () => {
    it('sends the "disabled" mail once, to the given address', async () => {
      await notifier.disabled(TO);

      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith({
        to: TO,
        ...twoFactorDisabledTemplate(),
      });
    });

    it('logs nothing when the mail is sent', async () => {
      await notifier.disabled(TO);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('sends different mails for enabled and disabled', async () => {
    await notifier.enabled(TO);
    await notifier.disabled(TO);

    const [first, second] = send.mock.calls.map(
      ([mail]) => (mail as { subject: string }).subject,
    );
    expect(first).not.toBe(second);
  });

  describe.each(['enabled', 'disabled'] as const)(
    '%s when the mail fails',
    (method) => {
      beforeEach(() => {
        send.mockRejectedValue(new Error(SECRET_ERROR));
      });

      it('does not throw', async () => {
        await expect(notifier[method](TO)).resolves.toBeUndefined();
      });

      it('logs one generic warning', async () => {
        await notifier[method](TO);

        expect(warn).toHaveBeenCalledTimes(1);
      });

      it('logs neither the address, the error nor the mail text', async () => {
        await notifier[method](TO);

        const logged = JSON.stringify(warn.mock.calls);
        expect(logged).not.toContain(TO);
        expect(logged).not.toContain('smtp exploded');
        expect(logged).not.toMatch(/two-factor authentication (is|was)/i);
      });
    },
  );
});
