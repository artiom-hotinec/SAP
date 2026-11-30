'use client';

import { useState } from 'react';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDrawer } from '@/shared/ui/ui-drawer';
import { UiFileDropzone } from '@/shared/ui/ui-file-dropzone';
import { UiIconUpload } from '@/shared/ui/icons/ui-icon-upload';
import { useUploadDocument } from '../model/use-upload-document';
import { DOCUMENT_ACCEPT } from '../model/validate-document';

export interface UploadDocumentButtonProps {
  patientId: string;
}

/** "Upload document" link; opens a drawer with a drop zone that uploads the chosen file at once. */
export function UploadDocumentButton({ patientId }: UploadDocumentButtonProps) {
  const [open, setOpen] = useState(false);
  const { error, isPending, upload } = useUploadDocument(patientId, () =>
    setOpen(false),
  );

  return (
    <>
      <UiButton
        variant="link"
        className="self-start text-body-md text-blue-50!"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Upload document
      </UiButton>
      {open && (
        <UiDrawer open title="Upload Document" onClose={() => setOpen(false)}>
          <UiFileDropzone
            icon={<UiIconUpload className="size-12" />}
            accept={DOCUMENT_ACCEPT}
            hint="Supports: PDF, PNG, JPEG"
            disabled={isPending}
            onFile={upload}
          />
          {isPending && (
            <p className="mt-3 text-center text-body-sm text-grey-700">
              Uploading…
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-3 text-center text-body-sm text-red-400"
            >
              {error}
            </p>
          )}
        </UiDrawer>
      )}
    </>
  );
}
