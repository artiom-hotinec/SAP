import { SignOutAllButton } from '@/features/auth/sign-out-all';

export function SignOutAllCard() {
  return (
    <section className="flex h-18 items-center justify-between rounded-lg border border-grey-500 bg-white pr-6 pl-6">
      <p className="text-body-md font-light text-grey-700">
        Sign out of <strong className="font-bold">all devices</strong>,
        including this one?
      </p>
      <SignOutAllButton className="w-48" />
    </section>
  );
}
