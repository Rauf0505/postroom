'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import type { CurrentUser, WorkspaceSummary } from '@postroom/shared';

export interface AuthSession {
  user: CurrentUser;
  workspace: WorkspaceSummary;
}

interface AuthContextValue {
  session: AuthSession | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setSession: (s: AuthSession | null) => void;
  login: (email: string, password: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isManager: boolean;
  canConnect: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api<AuthSession>('/auth/me');
      setSession(me);
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api<AuthSession>('/auth/login', { method: 'POST', body: { email, password } });
    setSession({ user: res.user, workspace: res.workspace });
    return res;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setSession(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      refresh,
      setSession,
      login,
      logout,
      isAdmin: session?.workspace.role === 'ADMIN',
      isManager: session?.workspace.role === 'MANAGER',
      canConnect: session?.workspace.role === 'ADMIN' || session?.workspace.role === 'MANAGER',
    }),
    [session, loading, refresh, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
