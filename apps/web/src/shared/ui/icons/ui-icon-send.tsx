import type { SVGProps } from 'react';

/** Paper-plane "send" arrow (message composer). */
export function UiIconSend(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d="M3.4 20.4 21 12 3.4 3.6 3.39 10.1 15 12 3.39 13.9l.01 6.5Z" />
    </svg>
  );
}
