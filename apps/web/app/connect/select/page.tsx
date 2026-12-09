import { Suspense } from 'react';
import { ConnectSelectPage } from '@/views/connect/ConnectSelectPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ConnectSelectPage />
    </Suspense>
  );
}
