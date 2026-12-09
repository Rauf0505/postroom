'use client';

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'error'>('working');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setState('error');
      setMessage('This verification link is missing its token.');
      return;
    }
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => setState('ok'))
      .catch((err) => {
        setState('error');
        setMessage(errorMessage(err));
      });
  }, [token]);

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand"><i>P</i>Postroom</div>
        <h1 style={{ fontSize: 22 }}>Email verification</h1>
        {state === 'working' ? <p className="muted">Verifying your email…</p> : null}
        {state === 'ok' ? <p className="form-ok">Your email is verified.</p> : null}
        {state === 'error' ? <p className="form-error">{message}</p> : null}
        <Link className="btn primary block" to="/">Go to Postroom</Link>
      </div>
    </div>
  );
}
