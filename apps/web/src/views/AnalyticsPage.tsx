'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AnalyticsOverviewDto, ClientDto, Provider } from '@postroom/shared';
import { api, errorMessage } from '../lib/api';
import { kfmt, providerColor, providerLabel, providerShort } from '../lib/format';
import { Avatar, Loading, PlatformChip, Seg, Sparkline } from '../components/ui';

export function AnalyticsPage() {
  const [range, setRange] = useState<7 | 30>(7);
  const [clientFilter, setClientFilter] = useState('all');

  const { data: clients } = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientDto[]>('/clients') });
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['analytics', range, clientFilter],
    queryFn: () =>
      api<AnalyticsOverviewDto>(`/analytics/overview?range=${range}${clientFilter === 'all' ? '' : `&clientId=${clientFilter}`}`),
  });

  const audience = useMemo(() => {
    const map = new Map<Provider, { followers: number; accounts: number }>();
    for (const a of data?.accounts ?? []) {
      const cur = map.get(a.provider) ?? { followers: 0, accounts: 0 };
      cur.followers += a.followers ?? 0;
      cur.accounts += 1;
      map.set(a.provider, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].followers - a[1].followers);
  }, [data]);

  const maxFollowers = Math.max(1, ...audience.map(([, v]) => v.followers));

  return (
    <>
      <div className="page-h">
        <div>
          <h1>Analytics</h1>
          <p className="sub">Followers, reach and engagement for every connected handle, from provider data.</p>
        </div>
        <div className="toolbar">
          <select aria-label="Filter by client" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
            <option value="all">All clients</option>
            {(clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Seg value={range} small label="Date range" options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }]} onChange={setRange} />
        </div>
      </div>

      {isLoading ? (
        <Loading />
      ) : isError ? (
        <p className="form-error">{errorMessage(error)}</p>
      ) : data ? (
        <>
          <div className="kpis">
            <div className="kpi"><b>{kfmt(data.totals.followers)}</b><span>Total followers (sum of accounts)</span></div>
            <div className="kpi"><b>{data.totals.reach === null ? 'Unavailable' : kfmt(data.totals.reach)}</b><span>Period-unique reach</span></div>
            <div className="kpi"><b>{data.totals.averageEngagement === null ? '—' : `${data.totals.averageEngagement}%`}</b><span>Average engagement</span></div>
            <div className="kpi"><b>{data.totals.posts}</b><span>Posts, last {range} days</span></div>
          </div>

          <div className="stack">
            {data.accounts.length ? (
              <section className="card tw">
                <table className="tbl">
                  <thead>
                    <tr><th>Client</th><th>Platform</th><th className="num">Followers</th><th className="num">Change</th><th className="num">Reach</th><th className="num">Engagement</th><th>Trend</th></tr>
                  </thead>
                  <tbody>
                    {data.accounts.map((a) => (
                      <tr key={a.accountId}>
                        <td>
                          <div className="who-c">
                            <Avatar name={a.clientName} hue={(a.clientName.charCodeAt(0) * 47) % 360} />
                            <div><b>{a.clientName}</b><small>{a.accountName}</small></div>
                          </div>
                        </td>
                        <td>
                          <PlatformChip provider={a.provider} />
                          {a.stale ? <span className="pill st-partial" title="Login expired or data is old"> Stale</span> : null}
                          {a.unavailable ? <span className="pill st-draft" title="No stored metrics for this account yet"> Unavailable</span> : null}
                        </td>
                        <td className="num">{kfmt(a.followers)}</td>
                        <td className="num">{a.change === null ? '—' : <span className={`dl ${a.change < 0 ? 'neg' : 'pos'}`}>{a.change < 0 ? '−' : '+'}{Math.abs(a.change).toLocaleString('en-US')}</span>}</td>
                        <td className="num">{a.reach === null ? 'Unavailable' : kfmt(a.reach)}</td>
                        <td className="num">{a.engagementRate === null ? '—' : `${a.engagementRate}%`}</td>
                        <td><Sparkline points={a.series.map((s) => s.value)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ) : (
              <p className="empty">No connected accounts to show. Connect accounts in Clients.</p>
            )}

            <section className="card">
              <div className="card-h"><h2>Audience by platform</h2></div>
              {audience.length ? (
                audience.map(([provider, v]) => (
                  <div className="bar" key={provider}>
                    <div className="bl">
                      <span className="pchip" style={{ ['--c' as any]: providerColor(provider) }}><b>{providerShort(provider)}</b>{providerLabel(provider)}</span>
                      <span className="note">{v.accounts} account{v.accounts === 1 ? '' : 's'}</span>
                    </div>
                    <b>{kfmt(v.followers)}</b>
                    <div className="bt"><i style={{ width: `${Math.max(4, Math.round((v.followers / maxFollowers) * 100))}%`, background: providerColor(provider) }} /></div>
                  </div>
                ))
              ) : (
                <p className="empty">No audience data yet.</p>
              )}
              <div className="card-b" style={{ paddingTop: 0 }}>
                <p className="note">Follower counts are account audience sizes, not unique people across platforms.</p>
              </div>
            </section>

            <section className="card">
              <div className="card-h"><h2>How to read these numbers</h2></div>
              <div className="card-b stack" style={{ gap: 8 }}>
                {data.notes.map((n) => <p className="note" key={n}>• {n}</p>)}
                <p className="note">Generated at {new Date(data.generatedAt).toLocaleString()}.</p>
              </div>
            </section>
          </div>
        </>
      ) : null}
    </>
  );
}
