import { Suspense } from 'react';
import { ForgotPasswordPage } from '@/views/auth/ForgotPasswordPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ForgotPasswordPage />
    </Suspense>
  );
}
