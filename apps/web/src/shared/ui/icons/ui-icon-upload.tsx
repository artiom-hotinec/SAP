import type { SVGProps } from 'react';

/** Arrow pointing up out of a tray (upload drop zone). */
export function UiIconUpload(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M12 20V4M5 11l7-7 7 7" />
    </svg>
  );
}
