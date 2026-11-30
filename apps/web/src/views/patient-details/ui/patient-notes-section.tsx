'use client';

import { useState } from 'react';
import { NoteList, usePatientNotesQuery } from '@/entities/patient-note';
import { NoteComposer } from '@/features/patient/add-note';
import { UiButton } from '@/shared/ui/ui-button';

export function PatientNotesSection({ patientId }: { patientId: string }) {
  const { data, isPending, isError, refetch } = usePatientNotesQuery(patientId);
  const [adding, setAdding] = useState(false);

  return (
    <section
      aria-label="Notes"
      className="flex flex-col gap-4 rounded-lg border border-grey-500 bg-white p-6"
    >
      <h2 className="text-body-md font-bold text-grey-800">Notes</h2>
      <NoteList
        notes={data}
        isPending={isPending}
        isError={isError}
        onRetry={() => void refetch()}
      />
      {adding ? (
        <NoteComposer
          patientId={patientId}
          onDone={() => setAdding(false)}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <UiButton
          variant="link"
          className="self-start text-body-md text-blue-50!"
          onClick={() => setAdding(true)}
        >
          Add new note
        </UiButton>
      )}
    </section>
  );
}
