export function twoFactorDisabledTemplate(): {
  subject: string;
  text: string;
  html: string;
} {
  const changed = 'Two-factor authentication was turned off for your account.';
  const advice =
    'If this was not you, reset your password and contact support.';

  return {
    subject: 'Two-factor authentication is off',
    text: [changed, advice].join('\n\n'),
    html: `<p>${changed}</p><p>${advice}</p>`,
  };
}
