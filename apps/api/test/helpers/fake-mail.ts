import {
  MailSendError,
  type MailService,
} from '../../src/mail/mail.service.js';

type SendArgs = Parameters<MailService['send']>[0];

/**
 * In-memory stand-in for `MailService` in e2e specs. Nothing goes over the
 * network; messages are stored so a test can read the confirmation link.
 *
 * Use it with:
 *   Test.createTestingModule({ imports: [AppModule] })
 *     .overrideProvider(MailService)
 *     .useValue(fakeMail)
 */
export class FakeMailService {
  /** Every message passed to `send`, oldest first. */
  readonly sent: SendArgs[] = [];
  private failNextSend = false;

  send(message: SendArgs): Promise<void> {
    if (this.failNextSend) {
      this.failNextSend = false;
      return Promise.reject(new MailSendError());
    }
    this.sent.push(message);
    return Promise.resolve();
  }

  lastTo(address: string): SendArgs | undefined {
    return this.sent.findLast((msg) => msg.to === address);
  }

  failNext(): void {
    this.failNextSend = true;
  }

  clear(): void {
    this.sent.length = 0;
    this.failNextSend = false;
  }
}
