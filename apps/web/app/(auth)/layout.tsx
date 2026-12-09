import type { ReactNode } from 'react';
import { PublicOnly } from '@/components/Protected';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <PublicOnly>{children}</PublicOnly>;
}
