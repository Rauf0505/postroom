'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '../lib/router';
import type { AnalyticsOverviewDto, ClientDto, PostDto, Provider } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { kfmt, providerLabel } from '../lib/format';
import { Avatar, Dot, Icon, Loading, Modal, PlatformChip, Seg, Sparkline } from '../components/ui';
import { PostRow } from '../components/PostRow';
import { useOpenPost } from './DashboardPage';

const STATUS_TEXT: Record<string, string> = {
  CONNECTED: 'Connected',
  EXPIRING: 'Login expires soon',
  EXPIRED: 'Login expired',
  REVOKED: 'Disconnected',
  ERROR: 'Connection error',
};

interface ProviderStatus {
  provider: Provider;
  label: string;
  configured: boolean;
}

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const openPost = useOpenPost();
  const qc = useQueryClient();
  const toast = useToast();
  const { isAdmin, canConnect } = useAuth();
  const [addOpen, setAddOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkProvider, setLinkProvider] = useState<Provider>('INSTAGRAM');
  const [linkUrl, setLinkUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState<7 | 30>(7);

  const { data: client, isLoading } = useQuery({
    queryKey: ['client', id],
    queryFn: () => api<ClientDto>(`/clients/${id}`),
    enabled: Boolean(id),
  });
  const { data: posts } = useQuery({
    queryKey: ['client-posts', id],
    queryFn: () => api<{ items: PostDto[]; total: number }>(`/posts?clientId=${id}&pageSize=100`),
    enabled: Boolean(id),
  });
  const { data: providers } = useQuery({
    queryKey: ['providers'],
    queryFn: () => api<ProviderStatus[]>('/oauth/providers'),
  });
  const { data: analytics } = useQuery({
    queryKey: ['client-analytics', id, range],
    queryFn: () => api<AnalyticsOverviewDto>(`/analytics/overview?range=${range}&clientId=${id}`),
    enabled: Boolean(id),
  });

  if (isLoading) return <Loading />;
  if (!client) return <p className="empty">Client not found.</p>;

  const upcoming = (posts?.items ?? []).filter((p) => !['PUBLISHED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(p.status));
  const past = (posts?.items ?? []).filter((p) => ['PUBLISHED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(p.status)).slice(0, 6);

  const startOauth = async (provider: Provider) => {
    setBusy(true);
    try {
      const res = await api<{ authorizationUrl: string }>(`/oauth/${provider.toLowerCase()}/start`, {
        method: 'POST',
        body: { clientId: id },
      });
      window.location.href = res.authorizationUrl;
    } catch (err) {
      toast(errorMessage(err), 'bad');
      setBusy(false);
    }
  };

  const reconnect = async (accountId: string) => {
    try {
      const res = await api<{ authorizationUrl: string }>(`/accounts/${accountId}/reconnect`, { method: 'POST' });
      window.location.href = res.authorizationUrl;
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  const disconnect = async (accountId: string, name: string) => {
    if (!window.confirm(`Disconnect ${name}? Existing posts on the social network are not deleted.`)) return;
    try {
      await api(`/accounts/${accountId}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['client', id] });
      await qc.invalidateQueries({ queryKey: ['clients'] });
      toast('Account disconnected.');
    } catch (err) {
      toast(errorMessage(err), 'bad');
    }
  };

  const createLink = async () => {
    setBusy(true);
    try {
      const res = await api<{ url: string; expiresAt: string }>('/connection-requests', {
        method: 'POST',
        body: { clientId: id, provider: linkProvider },
      });
      setLinkUrl(res.url);
    } catch (err) {
      toast(errorMessage(err), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="back" type="button" onClick={() => navigate('/clients')}>
        <Icon name="left" size={16} /> Clients
      </button>
      <div className="page-h">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <Avatar name={client.name} hue={client.hue} lg />
          <div>
            <h1>{client.name}</h1>
            <p className="sub">{client.timezone} · {client.accounts.length} accounts</p>
          </div>
        </div>
        <button className="btn primary" type="button" onClick={() => navigate(`/compose?client=${id}`)}>
          <Icon name="plus" size={16} /> New post for {client.name.split(' ')[0]}
        </button>
      </div>

      <div className="stack">
        <section className="card">
          <div className="card-h">
            <h2>Social accounts</h2>
            {canConnect ? (
              <div className="inline-actions">
                <button className="btn sm" type="button" onClick={() => { setAddOpen(true); setLinkUrl(''); }}>
                  <Icon name="plus" size={14} /> Add account
                </button>
                <button className="btn sm" type="button" onClick={() => { setLinkOpen(true); setLinkUrl(''); }}>Client link</button>
              </div>
            ) : null}
          </div>
          {client.accounts.length ? (
            client.accounts.map((a) => (
              <div className="arow" key={a.id}>
                <PlatformChip provider={a.provider} />
                <span className="s">
                  <Dot status={a.status} />
                  <span>
                    {a.accountName} · {STATUS_TEXT[a.status] ?? a.status}
                  </span>
                </span>
                <span className="btns">
                  {canConnect && a.status !== 'CONNECTED' ? (
                    <button className="btn sm primary" type="button" onClick={() => void reconnect(a.id)}>Reconnect</button>
                  ) : null}
                  {isAdmin ? (
                    <button className="btn sm danger" type="button" onClick={() => void disconnect(a.id, a.accountName)}>Remove</button>
                  ) : null}
                </span>
              </div>
            ))
          ) : (
            <p className="empty">No accounts connected yet. Connect the client's social accounts to start publishing.</p>
          )}
        </section>

        <section className="card">
          <div className="card-h">
            <h2>Performance</h2>
            <Seg value={range} small label="Date range" options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }]} onChange={setRange} />
          </div>
          {analytics && analytics.accounts.length ? (
            <div className="pgrid">
              {analytics.accounts.map((a) => (
                <div className="pt" key={a.accountId}>
                  <div className="top">
                    <PlatformChip provider={a.provider} />
                    {a.stale ? <span className="pill st-partial" title="Login expired or data is old">Stale</span> : null}
                  </div>
                  <div className="fl">
                    <div>
                      <div className="big">{kfmt(a.followers)}</div>
                      <span className="hd2">followers</span>{' '}
                      {a.change !== null ? <span className={`dl ${a.change < 0 ? 'neg' : 'pos'}`}>{a.change < 0 ? '−' : '+'}{Math.abs(a.change).toLocaleString('en-US')}</span> : <span className="dl">—</span>}
                    </div>
                    <Sparkline points={a.series.map((s) => s.value)} width={84} height={34} />
                  </div>
                  <div className="kv"><span>Reach</span><b>{a.reach === null ? 'Unavailable' : kfmt(a.reach)}</b></div>
                  <div className="kv"><span>Engagement</span><b>{a.engagementRate === null ? '—' : `${a.engagementRate}%`}</b></div>
                  <div className="kv"><span>Posts</span><b>{a.posts ?? 0}</b></div>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty">Connect an account and sync analytics to see its stats.</p>
          )}
          <p className="note" style={{ padding: '0 16px 14px' }}>
            Last {range} days, from provider metric snapshots. Missing metrics are shown as unavailable, never estimated.
          </p>
        </section>

        <section className="card">
          <div className="card-h"><h2>Upcoming and drafts</h2></div>
          {upcoming.length ? upcoming.map((p) => <PostRow key={p.id} post={p} onOpen={openPost} />) : <p className="empty">Nothing scheduled for this client.</p>}
        </section>

        <section className="card">
          <div className="card-h"><h2>Recent posts</h2></div>
          {past.length ? past.map((p) => <PostRow key={p.id} post={p} onOpen={openPost} />) : <p className="empty">No posts yet.</p>}
        </section>
      </div>

      {addOpen ? (
        <Modal title={`Connect an account for ${client.name}`} onClose={() => setAddOpen(false)}>
          <p className="note">You will be redirected to the platform's own sign-in page. Postroom never sees the password.</p>
          <div className="connect-list">
            {(providers ?? []).map((p) => (
              <button key={p.provider} className="account-option" type="button" disabled={!p.configured || busy} onClick={() => void startOauth(p.provider)}>
                <PlatformChip provider={p.provider} label={false} />
                <span className="m">
                  <b>{p.label}</b>
                  <small>{p.configured ? 'Connect' : 'Not configured on this server'}</small>
                </span>
              </button>
            ))}
          </div>
        </Modal>
      ) : null}

      {linkOpen ? (
        <Modal
          title="Client authorization link"
          onClose={() => setLinkOpen(false)}
          footer={
            <>
              <button className="btn" type="button" onClick={() => setLinkOpen(false)}>Close</button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => void createLink()}>{busy ? 'Creating…' : 'Create link'}</button>
            </>
          }
        >
          <p className="note">Send this one-time link to your client. They can authorize one account without dashboard access. It expires in 7 days and can be revoked.</p>
          <div className="fld">
            <label className="lbl" htmlFor="lp">Platform</label>
            <select id="lp" value={linkProvider} onChange={(e) => setLinkProvider(e.target.value as Provider)}>
              {(providers ?? []).map((p) => <option key={p.provider} value={p.provider}>{p.label}</option>)}
            </select>
          </div>
          {linkUrl ? (
            <div className="fld">
              <label className="lbl">Share this link</label>
              <p className="mono">{linkUrl}</p>
              <button className="btn sm" type="button" onClick={() => void navigator.clipboard?.writeText(linkUrl).then(() => toast('Link copied.'))}>Copy link</button>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </>
  );
}
