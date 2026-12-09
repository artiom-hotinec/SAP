import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPasswordPage } from '@/views/reset-password';

export const metadata: Metadata = {
  title: 'Reset Password',
  // The link carries a single-use token: don't pass it on in the Referer header.
  referrer: 'no-referrer',
};

async function ResetPasswordRoute({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;

  return <ResetPasswordPage token={Array.isArray(token) ? token[0] : token} />;
}

// With `cacheComponents`, reading `searchParams` has to happen under Suspense
// so the rest of the page can be prerendered.
export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  return (
    <Suspense>
      <ResetPasswordRoute searchParams={searchParams} />
    </Suspense>
  );
}
