'use client';

import { useState } from 'react';
import { useParams } from '../../lib/router';
import { useQuery } from '@tanstack/react-query';
import type { Provider } from '@postroom/shared';
import { api, errorMessage } from '../../lib/api';
import { Loading, PlatformChip } from '../../components/ui';

interface RequestInfo {
  clientName: string;
  workspaceName: string;
  provider: Provider;
  providerLabel: string;
  expiresAt: string;
}

/** Public landing page for an agency's secure client connection link. */
export function ConnectionRequestPage() {
  const { token = '' } = useParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data, isLoading, isError, error: queryError } = useQuery({
    queryKey: ['connection-request', token],
    queryFn: () => api<RequestInfo>(`/connection-requests/${encodeURIComponent(token)}`),
    retry: false,
  });

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ authorizationUrl: string }>(`/connection-requests/${encodeURIComponent(token)}/start`, { method: 'POST' });
      window.location.href = res.authorizationUrl;
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="card center-card">
      <div className="brand"><i>P</i>Postroom</div>
      {isLoading ? (
        <Loading label="Checking link…" />
      ) : isError ? (
        <p className="form-error">{errorMessage(queryError)}</p>
      ) : data ? (
        <>
          <div>
            <h1 style={{ fontSize: 22 }}>Connect a social account</h1>
            <p className="sub">
              {data.workspaceName} manages social media for <b>{data.clientName}</b>. This secure link only lets you connect one {data.providerLabel} account; it does not give access to the agency dashboard.
            </p>
          </div>
          <div className="inline-actions">
            <PlatformChip provider={data.provider} />
            <span className="note">Link expires {new Date(data.expiresAt).toLocaleDateString()}</span>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <button className="btn primary" type="button" onClick={() => void start()} disabled={busy}>
            {busy ? 'Opening…' : `Continue with ${data.providerLabel}`}
          </button>
          <p className="note">You will sign in on {data.providerLabel}'s own page. Postroom never sees your password.</p>
        </>
      ) : null}
    </div>
  );
}
