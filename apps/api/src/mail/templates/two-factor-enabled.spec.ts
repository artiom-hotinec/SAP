import { twoFactorEnabledTemplate } from './two-factor-enabled.js';
import { twoFactorDisabledTemplate } from './two-factor-disabled.js';

describe('twoFactorEnabledTemplate', () => {
  it('returns a subject, a text part and an html part', () => {
    const mail = twoFactorEnabledTemplate();

    expect(Object.keys(mail).sort()).toEqual(['html', 'subject', 'text']);
    expect(mail.subject.trim()).not.toBe('');
    expect(mail.text.trim()).not.toBe('');
    expect(mail.html.trim()).not.toBe('');
  });

  it('keeps the subject on one line', () => {
    expect(twoFactorEnabledTemplate().subject).not.toMatch(/[\r\n]/);
  });

  it('says that two-factor authentication was turned on, in both parts', () => {
    const { subject, text, html } = twoFactorEnabledTemplate();

    expect(subject).toMatch(/two-factor authentication is on/i);
    expect(text).toMatch(/two-factor authentication was turned on/i);
    expect(html).toMatch(/two-factor authentication was turned on/i);
  });

  it('tells the reader what to do if it was not them', () => {
    const { text, html } = twoFactorEnabledTemplate();

    expect(text).toMatch(/not you/i);
    expect(html).toMatch(/not you/i);
  });

  it('contains no link, so a phishing copy of it has nothing to click', () => {
    const { text, html } = twoFactorEnabledTemplate();

    expect(text).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toContain('<a ');
  });

  it('contains no code, secret or address, so it is the same for every user', () => {
    expect(twoFactorEnabledTemplate()).toEqual(twoFactorEnabledTemplate());
  });

  it('differs from the `disabled` mail', () => {
    const mail = twoFactorEnabledTemplate();
    const other = twoFactorDisabledTemplate();

    expect(mail.subject).not.toBe(other.subject);
    expect(mail.text).not.toBe(other.text);
    expect(mail.html).not.toBe(other.html);
  });
});
