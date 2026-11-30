import { UiButton } from '@/shared/ui/ui-button';

export interface PatientEditActionsProps {
  /** `id` of the edit `<form>` (from `usePatientEditForm`). */
  formId: string;
  isPending: boolean;
  onCancel: () => void;
  serverError?: string;
}

/** Cancel / Save pair shown in the page header while editing. */
export function PatientEditActions({
  formId,
  isPending,
  onCancel,
  serverError,
}: PatientEditActionsProps) {
  return (
    <div className="flex items-center gap-8">
      {serverError && (
        <p role="alert" className="text-body-sm text-red-400">
          {serverError}
        </p>
      )}
      <UiButton variant="cancel" onClick={onCancel}>
        Cancel
      </UiButton>
      <UiButton
        type="submit"
        form={formId}
        className="w-32.5"
        disabled={isPending}
      >
        Save
      </UiButton>
    </div>
  );
}
