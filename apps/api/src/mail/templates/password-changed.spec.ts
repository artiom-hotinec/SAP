import { passwordChangedTemplate } from './password-changed.js';

describe('passwordChangedTemplate', () => {
  it('returns a subject, a text part and an html part', () => {
    const mail = passwordChangedTemplate();

    expect(Object.keys(mail).sort()).toEqual(['html', 'subject', 'text']);
    expect(mail.subject.trim()).not.toBe('');
    expect(mail.text.trim()).not.toBe('');
    expect(mail.html.trim()).not.toBe('');
  });

  it('keeps the subject on one line', () => {
    expect(passwordChangedTemplate().subject).not.toMatch(/[\r\n]/);
  });

  it('says that the password was changed, in both parts', () => {
    const { text, html } = passwordChangedTemplate();

    expect(text).toMatch(/password (was|has been) changed/i);
    expect(html).toMatch(/password (was|has been) changed/i);
  });

  it('tells the reader what to do if it was not them', () => {
    const { text, html } = passwordChangedTemplate();

    expect(text).toMatch(/not you|did not (change|make)/i);
    expect(html).toMatch(/not you|did not (change|make)/i);
  });

  it('contains no link, so a phishing copy of it has nothing to click', () => {
    const { text, html } = passwordChangedTemplate();

    expect(text).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toContain('<a ');
  });
});
