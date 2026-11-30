'use client';

import Image from 'next/image';
import { useState } from 'react';
import {
  PatientAvatar,
  PatientClinicalInfo,
  PatientDevice,
  PatientProfile,
  usePatientQuery,
} from '@/entities/patient';
import { DeletePatientButton } from '@/features/patient/delete';
import { PatientPhotoControl } from '@/features/patient/photo';
import {
  PatientEditActions,
  PatientEditCards,
  usePatientEditForm,
} from '@/features/patient/upsert';
import type { PatientDto } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { UiLink } from '@/shared/ui/ui-link';
import { UiPageTitle } from '@/shared/ui/ui-page-title';

import { KamStatsCard } from './kam-stats-card';
import { PatientDocumentsSection } from './patient-documents-section';
import { PatientMessagesSection } from './patient-messages-section';
import { PatientNotesSection } from './patient-notes-section';

export interface PatientDetailsPageProps {
  id: string;
}

/** The short ID shown in the page title (the first 8 characters of the UUID). */
const shortId = (id: string) => id.slice(0, 8).toUpperCase();

export function PatientDetailsPage({ id }: PatientDetailsPageProps) {
  const { data, isPending, isError, error } = usePatientQuery(id);

  return (
    <div className="-mt-5.5 w-full max-w-266.75">
      <UiLink
        href={ROUTES.patients}
        className="mb-5.25 inline-flex items-center gap-2 text-blue-50!"
      >
        <Image src="/icons/arrow-left.svg" alt="" width={24} height={24} />
        Back to all patients
      </UiLink>

      {isError ? (
        <p role="alert" className="text-body-md text-grey-700">
          {error.response?.status === 404
            ? 'Patient not found.'
            : 'Failed to load patient.'}
        </p>
      ) : isPending ? (
        <PatientDetailsSkeleton />
      ) : (
        <PatientDetails patient={data} />
      )}
    </div>
  );
}

function PatientDetails({ patient }: { patient: PatientDto }) {
  const [editing, setEditing] = useState(false);
  const title = `Patient - ID ${shortId(patient.id)}`;

  return editing ? (
    // Mounted only while editing: each edit starts from the current values.
    <PatientEditMode
      patient={patient}
      title={title}
      onDone={() => setEditing(false)}
    />
  ) : (
    <>
      <div className="mb-6 flex items-center justify-between gap-4">
        <UiPageTitle className="text-grey-800">{title}</UiPageTitle>
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex cursor-pointer items-center gap-2 text-body-md font-bold text-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-200"
          >
            <Image src="/icons/edit.svg" alt="" width={24} height={24} />
            Edit patient
          </button>
          <DeletePatientButton patient={patient} />
        </div>
      </div>
      <Layout
        left={
          <>
            <PatientProfile
              patient={patient}
              avatarActions={
                <PatientPhotoControl
                  patientId={patient.id}
                  hasPhoto={patient.hasPhoto}
                />
              }
            />
            <PatientClinicalInfo patient={patient} />
            <PatientDevice patient={patient} />
          </>
        }
        patientId={patient.id}
      />
    </>
  );
}

function PatientEditMode({
  patient,
  title,
  onDone,
}: {
  patient: PatientDto;
  title: string;
  onDone: () => void;
}) {
  const { form, formId, onSubmit, isPending, serverError } = usePatientEditForm(
    { patient, onDone },
  );

  return (
    <>
      <div className="mb-6 flex items-center justify-between gap-4">
        <UiPageTitle className="text-grey-800">{title}</UiPageTitle>
        <PatientEditActions
          formId={formId}
          isPending={isPending}
          onCancel={onDone}
          serverError={serverError}
        />
      </div>
      <Layout
        left={
          <form
            id={formId}
            noValidate
            onSubmit={onSubmit}
            className="flex flex-col gap-6"
          >
            <PatientEditCards
              form={form}
              avatar={
                <>
                  <PatientAvatar key={patient.id} patient={patient} />
                  <PatientPhotoControl
                    patientId={patient.id}
                    hasPhoto={patient.hasPhoto}
                  />
                </>
              }
            />
          </form>
        }
        patientId={patient.id}
      />
    </>
  );
}

/** Two columns: the patient's cards on the left; messages, documents and notes on the right. The KAM Stats card spans both below. */
function Layout({
  left,
  patientId,
}: {
  left: React.ReactNode;
  patientId: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-[minmax(0,1fr)_364px] items-start gap-6">
        <div className="flex flex-col gap-6">{left}</div>
        <div className="flex flex-col gap-6">
          <PatientMessagesSection patientId={patientId} />
          <PatientDocumentsSection patientId={patientId} />
          <PatientNotesSection patientId={patientId} />
        </div>
      </div>
      <KamStatsCard patientId={patientId} />
    </div>
  );
}

function PatientDetailsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading patient">
      <div className="mb-6 h-12 w-72 animate-pulse rounded-lg bg-grey-200" />
      <div className="grid grid-cols-[minmax(0,1fr)_364px] gap-6">
        <div className="flex flex-col gap-6">
          <div className="h-100 animate-pulse rounded-lg border border-grey-500 bg-grey-200" />
          <div className="h-24 animate-pulse rounded-lg border border-grey-500 bg-grey-200" />
          <div className="h-56 animate-pulse rounded-lg border border-grey-500 bg-grey-200" />
        </div>
        <div className="flex flex-col gap-6">
          <div className="h-100 animate-pulse rounded-lg border border-grey-500 bg-grey-200" />
          <div className="h-32 animate-pulse rounded-lg border border-grey-500 bg-grey-200" />
        </div>
      </div>
    </div>
  );
}
