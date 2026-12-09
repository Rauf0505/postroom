import { Suspense } from 'react';
import { ComposerPage } from '@/views/ComposerPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ComposerPage />
    </Suspense>
  );
}
