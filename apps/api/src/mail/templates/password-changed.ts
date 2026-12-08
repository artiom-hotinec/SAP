export function passwordChangedTemplate(): {
  subject: string;
  text: string;
  html: string;
} {
  const changed = 'Your password has been changed.';
  const advice =
    'If this was not you, reset your password again and contact support.';

  return {
    subject: 'Your password has been changed',
    text: [changed, advice].join('\n\n'),
    html: `<p>${changed}</p><p>${advice}</p>`,
  };
}
