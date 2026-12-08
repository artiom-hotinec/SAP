import { escapeHtml } from './escape-html.js';

// Keep in step with PASSWORD_RESET_TTL_MS in auth/password-reset.service.ts.
const VALIDITY = '1 hour';

export function resetPasswordTemplate(link: string): {
  subject: string;
  text: string;
  html: string;
} {
  const escapedLink = escapeHtml(link);
  const intro =
    'We received a request to reset your password. Open the link below to choose a new one:';
  const validity = `The link is valid for ${VALIDITY} and works once.`;
  const ignore =
    'If you did not ask for this, ignore this mail. Your password stays the same.';

  return {
    subject: 'Reset your password',
    text: [intro, link, validity, ignore].join('\n\n'),
    html: [
      `<p>${intro}</p>`,
      `<p><a href="${escapedLink}">${escapedLink}</a></p>`,
      `<p>${validity}</p>`,
      `<p>${ignore}</p>`,
    ].join(''),
  };
}
