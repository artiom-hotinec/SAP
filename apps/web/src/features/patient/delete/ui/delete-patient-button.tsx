'use client';

import clsx from 'clsx';
import Image from 'next/image';
import { useState } from 'react';
import type { PatientDto } from '@/shared/api';
import { UiModal } from '@/shared/ui/ui-modal';
import { useDeletePatient } from '../model/use-delete-patient';

export interface DeletePatientButtonProps {
  patient: Pick<PatientDto, 'id' | 'firstName' | 'lastName'>;
  className?: string;
}

export function DeletePatientButton({
  patient,
  className,
}: DeletePatientButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const { mutate, isPending, isError } = useDeletePatient();
  const name = `${patient.firstName} ${patient.lastName}`;

  const handleConfirm = () => {
    setConfirming(false);
    mutate(patient.id);
  };

  return (
    <span className={clsx('inline-flex items-center gap-2', className)}>
      {isError && (
        <span role="alert" className="text-body-sm text-red-400">
          Couldn’t delete
        </span>
      )}
      <button
        type="button"
        aria-label={`Delete patient ${name}`}
        aria-haspopup="dialog"
        disabled={isPending}
        aria-busy={isPending || undefined}
        onClick={() => setConfirming(true)}
        className="inline-flex cursor-pointer items-center gap-2 text-body-md font-bold text-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-200 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Image src="/icons/trash.svg" alt="" width={24} height={24} />
        Delete patient
      </button>
      <UiModal
        open={confirming}
        title="Are you sure you want to delete this patient?"
        onConfirm={handleConfirm}
        onClose={() => setConfirming(false)}
      />
    </span>
  );
}
