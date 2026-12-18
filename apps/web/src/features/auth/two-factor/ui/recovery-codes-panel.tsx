'use client';

import { useState } from 'react';
import { UiButton } from '@/shared/ui/ui-button';
import { UiCheckbox } from '@/shared/ui/ui-checkbox';

export interface RecoveryCodesPanelProps {
  codes: string[];
  /** Called after the user confirmed they saved the codes. */
  onDone: () => void;
}

/** Shows the codes once. They live only in the props of this panel (component state upstream). */
export function RecoveryCodesPanel({ codes, onDone }: RecoveryCodesPanelProps) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-body-lg text-grey-700">
        Save these recovery codes somewhere safe. Each code works once if you
        lose your authenticator. They will not be shown again.
      </p>
      <ul
        aria-label="Recovery codes"
        className="grid grid-cols-2 gap-3 rounded-lg border border-grey-500 p-4 font-mono text-body-md text-grey-800"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex items-center gap-4">
        <UiButton type="button" variant="link" onClick={copy}>
          Copy codes
        </UiButton>
        {copied === 'yes' && (
          <span role="status" className="text-body-sm text-grey-700">
            Copied
          </span>
        )}
        {copied === 'failed' && (
          <span role="alert" className="text-body-sm text-red-400">
            Could not copy. Select the codes and copy them by hand.
          </span>
        )}
      </div>
      <UiCheckbox
        label="I saved my recovery codes"
        checked={saved}
        onChange={(event) => setSaved(event.target.checked)}
      />
      <UiButton type="button" disabled={!saved} onClick={onDone}>
        Done
      </UiButton>
    </div>
  );
}
