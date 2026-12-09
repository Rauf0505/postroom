'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../context/AuthContext';
import { Loading } from './ui';

export function Protected({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !session) router.replace('/login');
  }, [loading, session, router]);
  if (loading) return <Loading label="Checking your session…" />;
  if (!session) return null;
  return <>{children}</>;
}

export function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && session) router.replace('/');
  }, [loading, session, router]);
  if (loading) return <Loading label="Checking your session…" />;
  if (session) return null;
  return <>{children}</>;
}
