import type { SVGProps } from 'react';

/** Circled "i" shown next to a title; give the parent an accessible name. */
export function UiIconInfo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.7" r="0.6" fill="currentColor" />
    </svg>
  );
}
