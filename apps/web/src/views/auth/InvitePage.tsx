'use client';

import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from '../../lib/router';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { Loading } from '../../components/ui';

interface InvitePreview {
  workspaceName: string;
  email: string;
  role: string;
  hasAccount: boolean;
  expiresAt: string;
}

export function InvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, isLoading, isError, error: queryError } = useQuery({
    queryKey: ['invite-preview', token],
    queryFn: () => api<InvitePreview>(`/team/invitations/preview?token=${encodeURIComponent(token)}`),
    enabled: Boolean(token),
    retry: false,
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/team/invitations/accept', {
        method: 'POST',
        body: { token, password, ...(data?.hasAccount ? {} : { name }) },
      });
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand"><i>P</i>Postroom</div>
        {!token ? (
          <p className="form-error">This invitation link is missing its token.</p>
        ) : isLoading ? (
          <Loading label="Checking invitation…" />
        ) : isError ? (
          <p className="form-error">{errorMessage(queryError)}</p>
        ) : data ? (
          <>
            <div>
              <h1 style={{ fontSize: 22 }}>Join {data.workspaceName}</h1>
              <p className="sub">
                Invitation for {data.email} · role {data.role}
              </p>
            </div>
            {error ? <p className="form-error">{error}</p> : null}
            <form onSubmit={submit}>
              {!data.hasAccount ? (
                <div className="fld" style={{ marginBottom: 12 }}>
                  <label className="lbl" htmlFor="name">Your name</label>
                  <input id="name" required value={name} onChange={(e) => setName(e.target.value)} />
                </div>
              ) : null}
              <div className="fld">
                <label className="lbl" htmlFor="pw">{data.hasAccount ? 'Your existing password' : 'Choose a password'}</label>
                <input id="pw" type="password" autoComplete={data.hasAccount ? 'current-password' : 'new-password'} required value={password} onChange={(e) => setPassword(e.target.value)} />
                {data.hasAccount ? <span className="note">An account already exists for this email. Enter its password to join the workspace.</span> : null}
              </div>
              <button className="btn primary block" type="submit" disabled={busy} style={{ marginTop: 12 }}>
                {busy ? 'Joining…' : `Join ${data.workspaceName}`}
              </button>
            </form>
          </>
        ) : null}
        <div className="auth-foot"><Link to="/login">Back to sign in</Link></div>
      </div>
    </div>
  );
}
