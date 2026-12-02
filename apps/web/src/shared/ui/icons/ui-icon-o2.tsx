import type { SVGProps } from 'react';

/** "O2" mark: an open circle with a subscript 2 (Blood Oxygen). */
export function UiIconO2(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
      {...props}
    >
      <circle cx="10" cy="11" r="7.5" />
      <text
        x="18"
        y="21"
        fontSize="8"
        fill="currentColor"
        stroke="none"
        textAnchor="middle"
      >
        2
      </text>
    </svg>
  );
}
