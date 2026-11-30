'use client';

import clsx from 'clsx';
import { useState } from 'react';
import type { PatientDto } from '@/shared/api';
import { getInitials } from '@/shared/lib';
import { UiAvatar } from '@/shared/ui/ui-avatar';
import type { UiAvatarSize } from '@/shared/ui/ui-avatar';
import {
  getPatientPhotoUrl,
  usePatientPhotoVersion,
} from '../api/patient-photo';

/** Profile-card placeholder without a photo: blue circle with a person outline (Figma 7745-25137). */
function PersonPlaceholder() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-18.5 shrink-0 items-center justify-center rounded-full bg-blue-300 text-white"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="8" r="3.5" />
        <path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1H5Z" />
      </svg>
    </span>
  );
}

export interface PatientAvatarProps {
  patient: PatientDto;
  /** `sm` for list rows, `lg` (default) for the profile card. */
  size?: UiAvatarSize;
}

/** Patient photo (`GET /patients/:id/photo`); falls back to initials when there is none (404). */
export function PatientAvatar({ patient, size = 'lg' }: PatientAvatarProps) {
  const version = usePatientPhotoVersion(patient.id);
  // Track which version failed, so a new upload (new version) retries the image.
  const [failedVersion, setFailedVersion] = useState<number | null>(null);

  // No request at all without a photo (the API would answer 404). Uploading or
  // removing one refetches the patient, and `version` busts the browser cache.
  if (!patient.hasPhoto) {
    return size === 'sm' ? (
      <UiAvatar size={size} initials={getInitials(patient, patient.email)} />
    ) : (
      <PersonPlaceholder />
    );
  }

  if (failedVersion === version) {
    return size === 'sm' ? (
      <UiAvatar size={size} initials={getInitials(patient, patient.email)} />
    ) : (
      <PersonPlaceholder />
    );
  }

  return (
    <img
      src={getPatientPhotoUrl(patient.id, version)}
      alt=""
      loading={size === 'sm' ? 'lazy' : undefined}
      onError={() => setFailedVersion(version)}
      className={clsx(
        'shrink-0 rounded-full object-cover',
        size === 'sm' ? 'size-8' : 'size-18.5 border-2 border-blue-300',
      )}
    />
  );
}
