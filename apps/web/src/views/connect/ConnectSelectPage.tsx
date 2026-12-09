'use client';

import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from '../../lib/router';
import { useQuery } from '@tanstack/react-query';
import type { Provider } from '@postroom/shared';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Avatar, Loading, PlatformChip } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';

interface SelectionInfo {
  provider: Provider;
  clientId: string;
  clientName: string;
  connectionRequest: boolean;
  accounts: Array<{ externalAccountId: string; name: string; type: string; avatarUrl: string | null }>;
}

export function ConnectSelectPage() {
  const [params] = useSearchParams();
  const selection = params.get('selection') ?? '';
  const error = params.get('error');
  const navigate = useNavigate();
  const toast = useToast();
  const { session } = useAuth();
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const { data, isLoading, isError, error: queryError } = useQuery({
    queryKey: ['selection', selection],
    queryFn: () => api<SelectionInfo>(`/oauth/selection/${encodeURIComponent(selection)}`),
    enabled: Boolean(selection) && !error,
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
    setSubmitError('');
    try {
      await api('/oauth/accounts/select', {
        method: 'POST',
        body: { selectionToken: selection, externalAccountIds: Array.from(selected) },
      });
      toast('Account connected.');
      navigate(data ? `/clients/${data.clientId}` : '/clients');
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card center-card">
      <div className="brand"><i>P</i>Postroom</div>
      {error ? (
        <>
          <h1 style={{ fontSize: 22 }}>Could not connect</h1>
          <p className="form-error">{error}</p>
          <div className="inline-actions">
            <Link className="btn" to="/clients">Back to clients</Link>
          </div>
        </>
      ) : !selection ? (
        <p className="form-error">This link is missing its selection token. Start the connection again.</p>
      ) : isLoading ? (
        <Loading label="Loading authorized accounts…" />
      ) : isError ? (
        <>
          <p className="form-error">{errorMessage(queryError)}</p>
          <Link className="btn" to="/clients">Start again</Link>
        </>
      ) : data ? (
        <>
          <div>
            <h1 style={{ fontSize: 22 }}>Choose the account for {data.clientName}</h1>
            <p className="sub">These accounts were returned by {data.provider}. Nothing is connected until you confirm.</p>
          </div>
          {!session ? <p className="banner warn">Your session expired. Sign in again before connecting, or the server will reject the selection.</p> : null}
          {submitError ? <p className="form-error">{submitError}</p> : null}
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
          <div className="inline-actions">
            <button className="btn primary" type="button" onClick={() => void submit()} disabled={busy || !selected.size}>
              {busy ? 'Connecting…' : `Connect ${selected.size} account${selected.size === 1 ? '' : 's'}`}
            </button>
            <Link className="btn" to="/clients">Cancel</Link>
          </div>
        </>
      ) : null}
    </div>
  );
}
