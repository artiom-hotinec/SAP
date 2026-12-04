import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { Transporter } from 'nodemailer';
import type { Env } from '../config/env.validation.js';
import { MailSendError, MailService } from './mail.service.js';

const FROM = 'SAP <no-reply@sap.local>';

const message = {
  to: 'patient@example.com',
  subject: 'Confirm your email',
  text: 'Open https://app.example.com/confirm-email?token=secret-token',
  html: '<a href="https://app.example.com/confirm-email?token=secret-token">Confirm</a>',
};

const createService = (sendMail: ReturnType<typeof vi.fn>) => {
  const config = {
    get: (key: keyof Env) => (key === 'MAIL_FROM' ? FROM : undefined),
  } as unknown as ConfigService<Env, true>;

  return new MailService(config, {
    sendMail,
  } as unknown as Pick<Transporter, 'sendMail'>);
};

describe('MailService', () => {
  let errorLog: MockInstance<Logger['error']>;

  beforeEach(() => {
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the message through the transport with MAIL_FROM as the sender', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '1' });

    await createService(sendMail).send(message);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith({
      from: FROM,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  });

  it('resolves and logs no error when the transport succeeds', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '1' });

    await expect(
      createService(sendMail).send(message),
    ).resolves.toBeUndefined();

    expect(errorLog).not.toHaveBeenCalled();
  });

  it('throws a MailSendError when the transport fails', async () => {
    const sendMail = vi
      .fn()
      .mockRejectedValue(new Error('connect ECONNREFUSED'));

    await expect(createService(sendMail).send(message)).rejects.toBeInstanceOf(
      MailSendError,
    );
  });

  it('keeps the transport error as the cause of the MailSendError', async () => {
    const original = new Error('connect ECONNREFUSED');
    const sendMail = vi.fn().mockRejectedValue(original);

    await expect(createService(sendMail).send(message)).rejects.toMatchObject({
      cause: original,
    });
  });

  it('logs the failure once', async () => {
    const sendMail = vi
      .fn()
      .mockRejectedValue(new Error('connect ECONNREFUSED'));

    await createService(sendMail)
      .send(message)
      .catch(() => {});

    expect(errorLog).toHaveBeenCalledTimes(1);
  });

  it('never logs the address, the subject or the body, even when the transport error contains them', async () => {
    const sendMail = vi
      .fn()
      .mockRejectedValue(
        new Error(`550 mailbox ${message.to} rejected: ${message.text}`),
      );

    await createService(sendMail)
      .send(message)
      .catch(() => {});

    const logged = JSON.stringify(errorLog.mock.calls);

    expect(logged).not.toContain(message.to);
    expect(logged).not.toContain('secret-token');
    expect(logged).not.toContain(message.subject);
  });

  it('does not put the address or the token in the MailSendError message', async () => {
    const sendMail = vi
      .fn()
      .mockRejectedValue(
        new Error(`550 mailbox ${message.to} rejected: ${message.text}`),
      );

    const error = await createService(sendMail)
      .send(message)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailSendError);
    expect((error as MailSendError).message).not.toContain(message.to);
    expect((error as MailSendError).message).not.toContain('secret-token');
  });
});
