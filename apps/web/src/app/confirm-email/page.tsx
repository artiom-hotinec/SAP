import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ConfirmEmailPage } from '@/views/confirm-email';

export const metadata: Metadata = {
  title: 'Confirm Email',
  // The link carries a single-use token: don't pass it on in the Referer header.
  referrer: 'no-referrer',
};

async function ConfirmEmailRoute({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;

  return <ConfirmEmailPage token={Array.isArray(token) ? token[0] : token} />;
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
      <ConfirmEmailRoute searchParams={searchParams} />
    </Suspense>
  );
}
