'use client';

import {
  MessageThread,
  usePatientMessagesQuery,
} from '@/entities/patient-message';
import { MessageComposer } from '@/features/patient/send-message';

export function PatientMessagesSection({ patientId }: { patientId: string }) {
  const { data, isPending, isError, refetch } =
    usePatientMessagesQuery(patientId);
  return (
    <section
      aria-label="Message Patient"
      className="flex flex-col gap-4 rounded-lg border border-grey-500 bg-white p-6"
    >
      <h2 className="text-body-md font-bold text-grey-800">Message Patient</h2>
      <div className="min-h-64 rounded-lg bg-grey-200 p-4">
        <MessageThread
          messages={data}
          isPending={isPending}
          isError={isError}
          onRetry={() => void refetch()}
        />
      </div>
      <MessageComposer patientId={patientId} />
    </section>
  );
}
