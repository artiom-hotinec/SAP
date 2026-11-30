'use client';

import clsx from 'clsx';
import { MAX_MESSAGE_LENGTH } from '@/entities/patient-message';
import { UiIconSend } from '@/shared/ui/icons/ui-icon-send';
import { useSendMessage } from '../model/use-send-message';

export interface MessageComposerProps {
  patientId: string;
}

/** One-line "Type message here..." input with a send arrow (Figma 7745-25137). */
export function MessageComposer({ patientId }: MessageComposerProps) {
  const { body, error, isPending, onChange, submit } =
    useSendMessage(patientId);
  const errorId = `message-error-${patientId}`;
  const tooLong = body.length > MAX_MESSAGE_LENGTH;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-1"
    >
      <div className="flex items-center gap-6">
        <input
          type="text"
          aria-label="Message"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={body}
          readOnly={isPending}
          placeholder="Type message here..."
          onChange={(e) => onChange(e.target.value)}
          className={clsx(
            'min-w-0 flex-1 h-14 rounded-xl border bg-white px-4 text-body-lg text-grey-800 outline-none placeholder:text-grey-800',
            error || tooLong
              ? 'border-red-400'
              : 'border-red-50 focus:border-red-brand',
          )}
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={isPending}
          aria-busy={isPending || undefined}
          className="shrink-0 cursor-pointer text-red-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-brand disabled:cursor-not-allowed disabled:opacity-50"
        >
          <UiIconSend className="size-5" />
        </button>
      </div>
      <p
        id={errorId}
        role={error ? 'alert' : undefined}
        className="min-h-4 text-body-sm text-red-400"
      >
        {error ?? (tooLong ? `${body.length}/${MAX_MESSAGE_LENGTH}` : '')}
      </p>
    </form>
  );
}
