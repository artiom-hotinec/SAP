import type { SVGProps } from 'react';

/** Head profile with sound waves (Snoring). */
export function UiIconSnoring(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M8 3.5a6 6 0 0 0-4 5.6c0 2 1 3 1.5 4.4L4.5 16H7v3.5a1.5 1.5 0 0 0 1.5 1.5H13v-4" />
      <path d="M16 8.5c1 .9 1 2.6 0 3.5M18.5 6.5c2.2 2 2.2 5.5 0 7.5" />
    </svg>
  );
}
