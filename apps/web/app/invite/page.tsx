import { Suspense } from 'react';
import { InvitePage } from '@/views/auth/InvitePage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <InvitePage />
    </Suspense>
  );
}
