'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '../lib/router';
import type { ClientDto, PostDto } from '@postroom/shared';
import { zonedTimeToUtc } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { dayKey, fmtDate, fmtTime } from '../lib/format';
import { Icon, Loading } from '../components/ui';
import { PostRow } from '../components/PostRow';
import { useOpenPost } from './DashboardPage';

const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CalendarPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const openPost = useOpenPost();
  const tz = session?.workspace.timezone ?? 'Asia/Karachi';
  const nowParts = useMemo(() => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const [y, m, d] = p.split('-').map(Number);
    return { y, m: m - 1, d };
  }, [tz]);
  const [cursor, setCursor] = useState({ y: nowParts.y, m: nowParts.m });
  const [selected, setSelected] = useState(`${nowParts.y}-${String(nowParts.m + 1).padStart(2, '0')}-${String(nowParts.d).padStart(2, '0')}`);
  const [clientFilter, setClientFilter] = useState('all');

  const { data: clients } = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientDto[]>('/clients') });

  const grid = useMemo(() => {
    const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
    const lead = (first.getUTCDay() + 6) % 7;
    const dim = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
    const rows = Math.ceil((lead + dim) / 7);
    const start = new Date(Date.UTC(cursor.y, cursor.m, 1 - lead));
    return { rows, start, cells: rows * 7 };
  }, [cursor]);

  const from = useMemo(() => {
    const p = { y: grid.start.getUTCFullYear(), m: grid.start.getUTCMonth() + 1, d: grid.start.getUTCDate() };
    return zonedTimeToUtc({ year: p.y, month: p.m, day: p.d, hour: 0, minute: 0 }, tz);
  }, [grid.start, tz]);
  const to = useMemo(() => new Date(from.getTime() + grid.cells * 24 * 3600 * 1000), [from, grid.cells]);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['calendar', from.toISOString(), to.toISOString(), clientFilter],
    queryFn: () =>
      api<{ posts: PostDto[] }>(
        `/calendar?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}${clientFilter === 'all' ? '' : `&clientId=${clientFilter}`}`,
      ),
  });

  const byDay = useMemo(() => {
    const map: Record<string, PostDto[]> = {};
    for (const p of data?.posts ?? []) {
      if (!p.scheduledAt) continue;
      const k = dayKey(p.scheduledAt, tz);
      (map[k] = map[k] || []).push(p);
    }
    for (const k of Object.keys(map)) map[k].sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
    return map;
  }, [data, tz]);

  const todayKey = `${nowParts.y}-${String(nowParts.m + 1).padStart(2, '0')}-${String(nowParts.d).padStart(2, '0')}`;
  const selectedPosts = byDay[selected] ?? [];
  const move = (delta: number) => {
    const d = new Date(Date.UTC(cursor.y, cursor.m + delta, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  };

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Calendar</h1>
          <p className="sub">Every client, every platform, one schedule</p>
        </div>
        <button className="btn primary" type="button" onClick={() => navigate('/compose')}>
          <Icon name="plus" size={16} /> New post
        </button>
      </div>

      <div className="cal-bar">
        <div className="nv">
          <button className="btn sm" type="button" onClick={() => move(-1)} aria-label="Previous month"><Icon name="left" size={16} /></button>
          <h2>{MONL[cursor.m]} {cursor.y}</h2>
          <button className="btn sm" type="button" onClick={() => move(1)} aria-label="Next month"><Icon name="right" size={16} /></button>
        </div>
        <select aria-label="Filter by client" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
          <option value="all">All clients</option>
          {(clients ?? []).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      <div className="cal">
        {DOW.map((d) => <div className="wd" key={d}>{d}</div>)}
        {Array.from({ length: grid.cells }).map((_, i) => {
          const d = new Date(grid.start.getTime() + i * 24 * 3600 * 1000);
          const y = d.getUTCFullYear();
          const m = d.getUTCMonth();
          const day = d.getUTCDate();
          const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const posts = byDay[k] ?? [];
          const dim = m !== cursor.m;
          return (
            <button
              key={k}
              type="button"
              className={`day${dim ? ' dim' : ''}${k === selected ? ' sel' : ''}${k === todayKey ? ' today' : ''}`}
              onClick={() => setSelected(k)}
              aria-label={`${fmtDate(new Date(Date.UTC(y, m, day)), 'UTC')}, ${posts.length} posts`}
            >
              <span className="dn">{day}</span>
              {posts.slice(0, 3).map((p) => (
                <span key={p.id} className={`cc st-${p.status === 'DRAFT' ? 'draft' : p.status === 'PUBLISHED' ? 'published' : p.status === 'FAILED' ? 'failed' : p.status === 'PARTIAL' ? 'partial' : p.status === 'PUBLISHING' ? 'publishing' : 'scheduled'}`}>
                  {p.scheduledAt ? fmtTime(p.scheduledAt, tz) : 'Draft'} {p.clientName.split(' ')[0]}
                </span>
              ))}
              {posts.length > 3 ? <span className="more">+{posts.length - 3} more</span> : null}
              <span className="dotsrow">
                {posts.map((p) => <i key={p.id} className={`st-${p.status === 'PUBLISHED' ? 'published' : p.status === 'FAILED' ? 'failed' : p.status === 'PARTIAL' ? 'partial' : 'scheduled'}`} />)}
              </span>
            </button>
          );
        })}
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-h">
          <h2>{fmtDate(selected + 'T12:00:00Z', 'UTC')}</h2>
          <span className="note">{selectedPosts.length} {selectedPosts.length === 1 ? 'post' : 'posts'}</span>
        </div>
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <p className="empty form-error">{errorMessage(error)}</p>
        ) : selectedPosts.length ? (
          selectedPosts.map((p) => <PostRow key={p.id} post={p} onOpen={openPost} />)
        ) : (
          <p className="empty">
            No posts on this day. <button className="btn sm" type="button" onClick={() => navigate('/compose')}>Create one</button>
          </p>
        )}
      </section>
    </>
  );
}
