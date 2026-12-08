import { resetPasswordTemplate } from './reset-password.js';

const LINK = 'http://localhost:3000/reset-password?token=abc_DEF-123';
const HOSTILE_LINK =
  'http://localhost:3000/reset-password?token=a&b="><script>alert(1)</script>\'';

describe('resetPasswordTemplate', () => {
  it('returns a subject, a text part and an html part', () => {
    const mail = resetPasswordTemplate(LINK);

    expect(Object.keys(mail).sort()).toEqual(['html', 'subject', 'text']);
    expect(mail.subject.trim()).not.toBe('');
    expect(mail.text.trim()).not.toBe('');
    expect(mail.html.trim()).not.toBe('');
  });

  it('keeps the subject on one line and free of the link', () => {
    const { subject } = resetPasswordTemplate(LINK);

    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).not.toContain(LINK);
  });

  describe('text', () => {
    it('contains the link unchanged', () => {
      expect(resetPasswordTemplate(LINK).text).toContain(LINK);
    });

    it('says the link is valid for 1 hour', () => {
      expect(resetPasswordTemplate(LINK).text).toMatch(/1 hour/i);
    });

    it('tells the reader to ignore the mail if they did not ask for it', () => {
      expect(resetPasswordTemplate(LINK).text).toMatch(
        /did not (ask|request)/i,
      );
    });

    it('does not escape the link', () => {
      const { text } = resetPasswordTemplate(HOSTILE_LINK);

      expect(text).toContain(HOSTILE_LINK);
      expect(text).not.toContain('&amp;');
    });
  });

  describe('html', () => {
    it('shows the link as a clickable anchor and as text', () => {
      const { html } = resetPasswordTemplate(LINK);

      expect(html).toContain(`<a href="${LINK}">${LINK}</a>`);
    });

    it('says the link is valid for 1 hour', () => {
      expect(resetPasswordTemplate(LINK).html).toMatch(/1 hour/i);
    });

    it('escapes the link, so it cannot break out of the attribute or add markup', () => {
      const { html } = resetPasswordTemplate(HOSTILE_LINK);

      expect(html).not.toContain('<script>');
      expect(html).not.toContain('"><');
      expect(html).toContain(
        'href="http://localhost:3000/reset-password?token=a&amp;b=&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&#39;"',
      );
    });

    it('escapes the link in the visible text as well as in the href', () => {
      const { html } = resetPasswordTemplate(HOSTILE_LINK);

      expect(html.match(/&lt;script&gt;/g)).toHaveLength(2);
    });
  });
});
