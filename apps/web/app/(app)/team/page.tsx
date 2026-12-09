import { Suspense } from 'react';
import { TeamPage } from '@/views/TeamPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TeamPage />
    </Suspense>
  );
}
