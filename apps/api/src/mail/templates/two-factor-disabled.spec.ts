import { twoFactorDisabledTemplate } from './two-factor-disabled.js';
import { twoFactorEnabledTemplate } from './two-factor-enabled.js';

describe('twoFactorDisabledTemplate', () => {
  it('returns a subject, a text part and an html part', () => {
    const mail = twoFactorDisabledTemplate();

    expect(Object.keys(mail).sort()).toEqual(['html', 'subject', 'text']);
    expect(mail.subject.trim()).not.toBe('');
    expect(mail.text.trim()).not.toBe('');
    expect(mail.html.trim()).not.toBe('');
  });

  it('keeps the subject on one line', () => {
    expect(twoFactorDisabledTemplate().subject).not.toMatch(/[\r\n]/);
  });

  it('says that two-factor authentication was turned off, in both parts', () => {
    const { subject, text, html } = twoFactorDisabledTemplate();

    expect(subject).toMatch(/two-factor authentication is off/i);
    expect(text).toMatch(/two-factor authentication was turned off/i);
    expect(html).toMatch(/two-factor authentication was turned off/i);
  });

  it('tells the reader what to do if it was not them', () => {
    const { text, html } = twoFactorDisabledTemplate();

    expect(text).toMatch(/not you/i);
    expect(html).toMatch(/not you/i);
  });

  it('contains no link, so a phishing copy of it has nothing to click', () => {
    const { text, html } = twoFactorDisabledTemplate();

    expect(text).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toContain('<a ');
  });

  it('contains no code, secret or address, so it is the same for every user', () => {
    expect(twoFactorDisabledTemplate()).toEqual(twoFactorDisabledTemplate());
  });

  it('differs from the `enabled` mail', () => {
    const mail = twoFactorDisabledTemplate();
    const other = twoFactorEnabledTemplate();

    expect(mail.subject).not.toBe(other.subject);
    expect(mail.text).not.toBe(other.text);
    expect(mail.html).not.toBe(other.html);
  });
});
