import type { NextResponse } from 'next/server';

export const SESSION_COOKIE = 'pr_session';
export const CSRF_COOKIE = 'pr_csrf';

export interface IssuedSession {
  rawToken: string;
  csrfToken: string;
  expiresAt: Date;
  ttlMs: number;
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

export function applySessionCookies(res: NextResponse, session: IssuedSession, secure: boolean): void {
  res.cookies.set(SESSION_COOKIE, session.rawToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(session.ttlMs / 1000),
  });
  res.cookies.set(CSRF_COOKIE, session.csrfToken, {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(session.ttlMs / 1000),
  });
}

export function clearSessionCookies(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  res.cookies.set(CSRF_COOKIE, '', { httpOnly: false, path: '/', maxAge: 0 });
}
