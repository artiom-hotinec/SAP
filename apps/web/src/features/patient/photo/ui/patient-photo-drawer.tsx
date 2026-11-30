'use client';

import { useCallback, useEffect, useState } from 'react';
import { UiButton } from '@/shared/ui/ui-button';
import { UiDrawer } from '@/shared/ui/ui-drawer';
import { UiFileDropzone } from '@/shared/ui/ui-file-dropzone';
import { UiIconCamera } from '@/shared/ui/icons/ui-icon-camera';
import { cropToBlob } from '../model/crop-image';
import type { CropState } from '../model/crop-image';
import { PHOTO_ACCEPT, validatePhotoFile } from '../model/validate-photo';
import { CIRCLE, PhotoCropper } from './photo-cropper';

export interface PatientPhotoDrawerProps {
  open: boolean;
  title: string;
  isPending: boolean;
  /** Message from a failed upload. */
  error?: string | null;
  onClose: () => void;
  /** Called with the file to upload (the cropped JPEG, or the original if it can't be previewed). */
  onSave: (file: File) => void;
}

const INITIAL_CROP: CropState = { zoom: 1, offsetX: 0, offsetY: 0 };

/** "Add Patient Photo": drop zone, then reposition/zoom, then Save. Mount only while open. */
export function PatientPhotoDrawer({
  open,
  title,
  isPending,
  error,
  onClose,
  onSave,
}: PatientPhotoDrawerProps) {
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [crop, setCrop] = useState<CropState>(INITIAL_CROP);
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);

    setSrc(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleFile = (chosen: File) => {
    const message = validatePhotoFile(chosen);

    setFileError(message);
    if (message) return;
    setCrop(INITIAL_CROP);
    setImage(null);
    setFile(chosen);
  };

  const handleImage = useCallback(
    (decoded: HTMLImageElement | null) => setImage(decoded),
    [],
  );

  const save = async () => {
    if (!file) return;
    if (!image) return onSave(file); // can't be decoded here (TIFF): upload as is
    const blob = await cropToBlob(image, crop, CIRCLE);

    onSave(blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file);
  };

  const shownError = fileError ?? error;

  return (
    <UiDrawer
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-10">
          <UiButton variant="cancel" onClick={onClose}>
            Cancel
          </UiButton>
          <UiButton
            className="w-32.5"
            disabled={!file || isPending}
            onClick={() => void save()}
          >
            Save
          </UiButton>
        </div>
      }
    >
      {file && src ? (
        <PhotoCropper
          src={src}
          state={crop}
          onStateChange={setCrop}
          onImage={handleImage}
        />
      ) : (
        <UiFileDropzone
          icon={<UiIconCamera className="h-12 w-auto" />}
          accept={PHOTO_ACCEPT}
          hint="Supports: JPG, PNG, TIFF"
          onFile={handleFile}
        />
      )}
      {shownError && (
        <p role="alert" className="mt-3 text-center text-body-sm text-red-400">
          {shownError}
        </p>
      )}
    </UiDrawer>
  );
}
