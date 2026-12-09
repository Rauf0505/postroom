'use client';

import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from '../lib/router';
import type { ClientDto, DashboardDto, PostDto } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { fmtDate, fmtTime, providerColor, providerShort, whenLabel } from '../lib/format';
import { Avatar, Icon, Loading, PlatformChip, StatusPill } from '../components/ui';
import { PostRow } from '../components/PostRow';

export function useOpenPost() {
  const [, setParams] = useSearchParams();
  return (id: string) => {
    const next = new URLSearchParams(window.location.search);
    next.set('post', id);
    setParams(next, { replace: false });
  };
}

function AccountDots({ client }: { client: ClientDto }) {
  return (
    <span className="dots6">
      {client.accounts.map((a) => (
        <span key={a.id} className="pchip" style={{ ['--c' as any]: providerColor(a.provider), padding: '2px 3px' }} title={`${a.provider}: ${a.status}`}>
          <b>{providerShort(a.provider)}</b>
          <span className={`dot ${a.status.toLowerCase()}`} />
        </span>
      ))}
    </span>
  );
}

function AttentionRow({ post, onOpen }: { post: PostDto; onOpen: (id: string) => void }) {
  const failed = post.targets.filter((t) => ['FAILED', 'NEEDS_RECONCILIATION', 'AWAITING_USER_ACTION'].includes(t.status));
  const t = failed[0];
  if (!t) return null;
  return (
    <div className="att">
      <div className="t">
        <Avatar name={post.clientName} hue={post.clientHue} />
        <b>{post.clientName}</b>
        <PlatformChip provider={t.provider} story={t.destination === 'STORY'} />
        <span className="note">
          {whenLabel(post.scheduledAt, post.timezone)}
          {post.scheduledAt ? `, ${fmtTime(post.scheduledAt, post.timezone)}` : ''}
        </span>
      </div>
      <p>{t.lastError || 'Failed'}</p>
      <button className="btn sm primary" type="button" onClick={() => onOpen(post.id)}>
        Review
      </button>
    </div>
  );
}

export function DashboardPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const openPost = useOpenPost();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<DashboardDto>('/dashboard'),
    refetchInterval: 30_000,
  });

  const tz = session?.workspace.timezone ?? 'Asia/Karachi';

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Overview</h1>
          <p className="sub">{fmtDate(new Date(), tz)} · times in {tz}</p>
        </div>
        <button className="btn primary" type="button" onClick={() => navigate('/compose')}>
          <Icon name="plus" size={16} /> New post
        </button>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <p className="form-error">{errorMessage(error)}</p>
      ) : !data ? null : (
        <>
          <div className="kpis">
            <button className="kpi" type="button" onClick={() => navigate('/calendar')}>
              <b>{data.scheduled}</b>
              <span>Scheduled</span>
            </button>
            <button className="kpi" type="button" onClick={() => navigate('/calendar')}>
              <b>{data.publishedThisWeek}</b>
              <span>Published this week</span>
            </button>
            <div className={`kpi ${data.failed ? 'bad' : ''}`}>
              <b>{data.failed}</b>
              <span>Failed, need attention</span>
            </div>
            <button className={`kpi ${data.loginsToRenew ? 'warn' : ''}`} type="button" onClick={() => navigate('/clients')}>
              <b>{data.loginsToRenew}</b>
              <span>Logins to renew</span>
            </button>
          </div>

          <div className="cols">
            <div className="stack">
              <section className="card">
                <div className="card-h"><h2>Needs attention</h2></div>
                {data.needsAttention.length ? (
                  data.needsAttention.map((p) => <AttentionRow key={p.id} post={p} onOpen={openPost} />)
                ) : (
                  <p className="empty">Every post went out. Nothing to fix.</p>
                )}
              </section>
              <section className="card">
                <div className="card-h">
                  <h2>Next 48 hours</h2>
                  <button className="btn sm" type="button" onClick={() => navigate('/calendar')}>Calendar</button>
                </div>
                {data.next48Hours.length ? (
                  data.next48Hours.map((p) => <PostRow key={p.id} post={p} onOpen={openPost} />)
                ) : (
                  <p className="empty">Nothing scheduled in the next two days.</p>
                )}
              </section>
            </div>
            <div className="stack">
              <section className="card">
                <div className="card-h"><h2>Clients</h2><button className="btn sm" type="button" onClick={() => navigate('/clients')}>All</button></div>
                {data.clients.length ? (
                  data.clients.map((c) => (
                    <button className="crow" key={c.id} type="button" onClick={() => navigate(`/clients/${c.id}`)}>
                      <Avatar name={c.name} hue={c.hue} />
                      <span className="m">
                        <b>{c.name}</b>
                        <small>{c.scheduledCount ? `${c.scheduledCount} scheduled` : 'Nothing scheduled'}</small>
                      </span>
                      <AccountDots client={c} />
                    </button>
                  ))
                ) : (
                  <p className="empty">No clients assigned to you yet.</p>
                )}
              </section>
              <section className="card">
                <div className="card-h"><h2>Publishing window</h2></div>
                <div className="card-b stack" style={{ gap: 10 }}>
                  <p className="note">Scheduled posts publish from the server worker, even when your browser is closed.</p>
                  <div className="inline-actions">
                    <StatusPill status="SCHEDULED" />
                    <StatusPill status="PUBLISHED" />
                    <StatusPill status="PARTIAL" />
                    <StatusPill status="FAILED" />
                  </div>
                  <p className="note">Partial posts publish per platform: if one fails, only that platform is retried.</p>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </>
  );
}
