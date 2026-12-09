import { Suspense } from 'react';
import { CalendarPage } from '@/views/CalendarPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CalendarPage />
    </Suspense>
  );
}
