import { Suspense } from 'react';
import { ConnectClientPage } from '@/views/connect/ConnectClientPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ConnectClientPage />
    </Suspense>
  );
}
