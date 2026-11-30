import type { SVGProps } from 'react';

/** Two overlapping chat bubbles: the empty state of the message thread. */
export function UiIconChat(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 56"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M26 14h26a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-2v8l-9-8H26a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6Z"
        fill="#9089f7"
      />
      <path
        d="M10 2h26a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H20l-9 8v-8H10a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6Z"
        fill="#2c1ff5"
      />
      <circle cx="14" cy="15" r="2.6" fill="#fff" />
      <circle cx="23" cy="15" r="2.6" fill="#fff" />
      <circle cx="32" cy="15" r="2.6" fill="#fff" />
    </svg>
  );
}
