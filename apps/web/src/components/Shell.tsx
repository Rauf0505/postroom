'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from '../lib/router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationDto } from '@postroom/shared';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { relativeTime } from '../lib/format';
import { Avatar, Icon } from './ui';
import { PostDrawer } from './PostDrawer';

const NAV = [
  ['dashboard', 'Dashboard', 'dash'],
  ['calendar', 'Calendar', 'cal'],
  ['analytics', 'Analytics', 'chart'],
  ['compose', 'New post', 'plus'],
  ['clients', 'Clients', 'brief'],
  ['team', 'Team', 'users'],
] as const;

function NotificationsButton({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ unread: number; items: NotificationDto[] }>('/notifications'),
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const markAll = async () => {
    await api('/notifications/read-all', { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const markOne = async (id: string) => {
    await api(`/notifications/${id}/read`, { method: 'POST' });
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <div className="notif-wrap" ref={wrap}>
      <button className={`btn ${compact ? 'sm' : 'sm'} bell`} type="button" aria-label="Notifications" onClick={() => setOpen((v) => !v)}>
        <Icon name="bell" size={16} />
        {data?.unread ? <span className="badge">{data.unread > 9 ? '9+' : data.unread}</span> : null}
        {compact ? null : 'Alerts'}
      </button>
      {open ? (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <header>
            <b>Notifications</b>
            <button className="btn sm ghost" type="button" onClick={markAll}>
              Mark all read
            </button>
          </header>
          {data?.items.length ? (
            data.items.map((n) => (
              <button
                key={n.id}
                type="button"
                className={`notif-item ${n.readAt ? '' : 'unread'}`}
                style={{ border: 0, borderTop: '1px solid var(--line)', background: n.readAt ? 'none' : 'var(--accent-tint)', textAlign: 'left', cursor: 'pointer', width: '100%' }}
                onClick={() => void markOne(n.id)}
              >
                <b>{n.title}</b>
                <span className="small">{n.body}</span>
                <small>{relativeTime(n.createdAt)}</small>
              </button>
            ))
          ) : (
            <p className="empty">Nothing yet. Alerts appear here when publishing needs attention.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const active = location.pathname === '/' ? 'dashboard' : location.pathname.split('/')[1];

  if (!session) return null;

  const go = (path: string) => navigate(path === 'dashboard' ? '/' : `/${path}`);
  const navButtons = (mobile: boolean) =>
    NAV.map(([key, label, icon]) => (
      <button key={key} type="button" className={`${active === key ? 'on' : ''}${key === 'compose' ? ' cta' : ''}`} onClick={() => go(key)}>
        <span className="ico">
          <Icon name={icon} size={mobile ? 20 : 18} />
        </span>
        {mobile ? label.replace('New post', 'Post') : label}
      </button>
    ));

  return (
    <>
      <div className="app">
        <aside className="side">
          <div className="brand">
            <i>P</i>Postroom
          </div>
          <nav className="nav" aria-label="Main">
            {navButtons(false)}
          </nav>
          <div className="who">
            <span className="lbl">Signed in</span>
            <div className="who-c">
              <Avatar name={session.user.name} hue={(session.user.name.charCodeAt(0) * 37) % 360} />
              <div style={{ minWidth: 0 }}>
                <b>{session.user.name}</b>
                <small>
                  {session.workspace.role} · {session.workspace.name}
                </small>
              </div>
            </div>
            <div className="inline-actions">
              <NotificationsButton />
              <button className="btn sm" type="button" onClick={() => void logout()}>
                <Icon name="logout" size={14} /> Sign out
              </button>
            </div>
          </div>
        </aside>
        <div>
          <div className="topbar">
            <div className="brand">
              <i>P</i>Postroom
            </div>
            <div className="inline-actions">
              <NotificationsButton compact />
              <button className="btn sm" type="button" onClick={() => void logout()} aria-label="Sign out">
                <Icon name="logout" size={16} />
              </button>
            </div>
          </div>
          <main>
            {session.user.emailVerified ? null : (
              <div className="verify-banner">
                <span>Your email is not verified yet. Verify it to secure your account and enable password recovery.</span>
                <Link className="btn sm" to={`/verify-email?email=${encodeURIComponent(session.user.email)}`}>
                  Verify email
                </Link>
              </div>
            )}
            {children}
          </main>
        </div>
      </div>
      <nav className="tabbar" aria-label="Main">
        {navButtons(true)}
      </nav>
      <PostDrawer />
    </>
  );
}
