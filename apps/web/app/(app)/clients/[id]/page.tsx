import { Suspense } from 'react';
import { ClientDetailPage } from '@/views/ClientDetailPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ClientDetailPage />
    </Suspense>
  );
}
