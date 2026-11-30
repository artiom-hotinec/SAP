'use client';

import clsx from 'clsx';
import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface UiFileDropzoneProps {
  /** Big icon above the text (camera, upload arrow, ...). */
  icon: ReactNode;
  /** `accept` attribute of the file input. */
  accept: string;
  /** Supported-formats line under the text, e.g. "Supports: JPG, PNG, TIFF". */
  hint: string;
  /** Called with the chosen or dropped file. */
  onFile: (file: File) => void;
  disabled?: boolean;
  className?: string;
}

/** Dashed drop area: "Drop your image here, or browse" (Figma 3519-20967 / 3519-21760). */
export function UiFileDropzone({
  icon,
  accept,
  hint,
  onFile,
  disabled,
  className,
}: UiFileDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file && !disabled) onFile(file);
      }}
      className={clsx(
        'flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center',
        dragging ? 'border-blue-300 bg-blue-300/5' : 'border-grey-500',
        className,
      )}
    >
      <div className="text-grey-700">{icon}</div>
      <p className="text-body-sm font-bold text-grey-700">
        Drop your image here, or{' '}
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="cursor-pointer text-blue-300 focus-visible:outline-2 focus-visible:outline-blue-300"
        >
          browse
        </button>
      </p>
      <p className="text-body-sm font-light text-grey-600">{hint}</p>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </div>
  );
}
