import { escapeHtml } from './escape-html.js';

export function confirmEmailTemplate(link: string): {
  subject: string;
  text: string;
  html: string;
} {
  const escapedLink = escapeHtml(link);
  return {
    subject: 'Confirm your email address',
    text: `Please confirm your email address by clicking the following link: ${link}`,
    html: `<p>Please confirm your email address by clicking the following link:</p><p><a href="${escapedLink}">${escapedLink}</a></p>`,
  };
}
