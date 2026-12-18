export function recoveryCodeUsedTemplate(left: number): {
  subject: string;
  text: string;
  html: string;
} {
  const used = `A recovery code was used to sign in to your account. You have ${left} recovery codes left.`;
  const advice =
    'If this was not you, reset your password and contact support.';

  return {
    subject: 'A recovery code was used',
    text: `${used} ${advice}`,
    html: `<p>${used}</p><p>${advice}</p>`,
  };
}
