'use client';

import { useState } from 'react';
import { useSearchParams } from '../../lib/router';
import { useQuery } from '@tanstack/react-query';
import type { Provider } from '@postroom/shared';
import { api, errorMessage } from '../../lib/api';
import { Avatar, Loading, PlatformChip } from '../../components/ui';

interface SelectionInfo {
  provider: Provider;
  clientId: string;
  clientName: string;
  connectionRequest: boolean;
  accounts: Array<{ externalAccountId: string; name: string; type: string; avatarUrl: string | null }>;
}

/** Client-facing confirmation page reached from a secure connection link. */
export function ConnectClientPage() {
  const [params] = useSearchParams();
  const selection = params.get('selection') ?? '';
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading, isError, error: queryError } = useQuery({
    queryKey: ['selection', selection],
    queryFn: () => api<SelectionInfo>(`/oauth/selection/${encodeURIComponent(selection)}`),
    enabled: Boolean(selection),
    retry: false,
  });

  const selected = checked.size ? checked : new Set(data?.accounts.map((a) => a.externalAccountId) ?? []);
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/oauth/selection/${encodeURIComponent(selection)}/select`, {
        method: 'POST',
        body: { externalAccountIds: Array.from(selected) },
      });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card center-card">
      <div className="brand"><i>P</i>Postroom</div>
      {done ? (
        <>
          <h1 style={{ fontSize: 22 }}>Account connected</h1>
          <p className="sub">Your social account is now linked. You can close this page.</p>
        </>
      ) : !selection ? (
        <p className="form-error">This link is missing its authorization result. Open the connection link again.</p>
      ) : isLoading ? (
        <Loading label="Loading…" />
      ) : isError ? (
        <p className="form-error">{errorMessage(queryError)}</p>
      ) : data ? (
        <>
          <div>
            <h1 style={{ fontSize: 22 }}>Connect {data.provider} for {data.clientName}</h1>
            <p className="sub">Confirm the account below. No dashboard access is granted by this link.</p>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <div className="connect-list">
            {data.accounts.map((a) => (
              <button key={a.externalAccountId} type="button" className={`account-option ${selected.has(a.externalAccountId) ? 'on' : ''}`} onClick={() => toggle(a.externalAccountId)} aria-pressed={selected.has(a.externalAccountId)}>
                <Avatar name={a.name} hue={(a.name.charCodeAt(0) * 31) % 360} />
                <span className="m">
                  <b>{a.name}</b>
                  <small>{a.type}</small>
                </span>
                <PlatformChip provider={data.provider} label={false} />
              </button>
            ))}
          </div>
          <button className="btn primary" type="button" onClick={() => void submit()} disabled={busy || !selected.size}>
            {busy ? 'Connecting…' : 'Confirm connection'}
          </button>
        </>
      ) : null}
    </div>
  );
}
