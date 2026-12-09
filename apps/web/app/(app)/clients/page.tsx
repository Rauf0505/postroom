import { Suspense } from 'react';
import { ClientsPage } from '@/views/ClientsPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ClientsPage />
    </Suspense>
  );
}
