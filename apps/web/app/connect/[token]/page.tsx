import { Suspense } from 'react';
import { ConnectionRequestPage } from '@/views/connect/ConnectionRequestPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ConnectionRequestPage />
    </Suspense>
  );
}
