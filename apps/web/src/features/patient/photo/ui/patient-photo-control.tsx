'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { UiIconCamera } from '@/shared/ui/icons/ui-icon-camera';
import { usePatientPhoto } from '../model/use-patient-photo';
import { PatientPhotoDrawer } from './patient-photo-drawer';

export interface PatientPhotoControlProps {
  patientId: string;
  hasPhoto: boolean;
}

/**
 * The "+" badge on the avatar (place it inside a `relative` box): its menu offers
 * Add / Change photo (opens the photo drawer) and Delete photo (Figma 3519-20967, 4036-31434).
 */
export function PatientPhotoControl({
  patientId,
  hasPhoto,
}: PatientPhotoControlProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { error, isPending, upload, remove } = usePatientPhoto(patientId);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const itemClass =
    'flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-body-sm whitespace-nowrap text-grey-700 hover:bg-grey-200';

  return (
    <div ref={rootRef} className="absolute -right-1 -bottom-1">
      <button
        type="button"
        aria-label="Edit photo"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        disabled={isPending}
        onClick={() => setMenuOpen((open) => !open)}
        className="flex size-6 cursor-pointer items-center justify-center rounded bg-blue-50 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-200 disabled:opacity-50"
      >
        <span aria-hidden="true" className="text-h5 leading-none">
          +
        </span>
      </button>
      {menuOpen && (
        <div
          role="menu"
          className="absolute top-full left-0 z-10 mt-1 min-w-36 rounded border border-grey-500 bg-white py-1 shadow-md"
        >
          <button
            role="menuitem"
            type="button"
            className={itemClass}
            onClick={() => {
              setMenuOpen(false);
              setDrawerOpen(true);
            }}
          >
            <UiIconCamera className="h-3.5 w-auto" />
            {hasPhoto ? 'Change photo' : 'Add photo'}
          </button>
          {hasPhoto && (
            <button
              role="menuitem"
              type="button"
              className={itemClass}
              onClick={() => {
                setMenuOpen(false);
                remove();
              }}
            >
              <Image src="/icons/trash.svg" alt="" width={16} height={16} />
              Delete photo
            </button>
          )}
        </div>
      )}
      {error && !drawerOpen && (
        <p
          role="alert"
          className="absolute top-full left-0 mt-1 w-40 text-body-sm text-red-400"
        >
          {error}
        </p>
      )}
      {drawerOpen && (
        <PatientPhotoDrawer
          open
          title={hasPhoto ? 'Change Patient Photo' : 'Add Patient Photo'}
          isPending={isPending}
          error={error}
          onClose={() => setDrawerOpen(false)}
          onSave={(file) => {
            upload(file, { onSuccess: () => setDrawerOpen(false) });
          }}
        />
      )}
    </div>
  );
}
