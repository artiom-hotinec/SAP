import { TwoFactorCard } from '@/features/auth/two-factor';
import { UiPageTitle } from '@/shared/ui/ui-page-title';
import { AccountSection } from './account-section';
import { SignOutAllCard } from './sign-out-all-card';
import { UrgentEmailCard } from './urgent-email-card';

export function SettingsPage() {
  return (
    <div className="w-full max-w-266.75">
      <UiPageTitle>Settings</UiPageTitle>
      <div className="mt-6 flex flex-col gap-6">
        <AccountSection />
        <TwoFactorCard />
        <SignOutAllCard />
        <UrgentEmailCard />
      </div>
    </div>
  );
}
