'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { Alert, AuthShell, OtpInput, ResendTimer, maskEmail } from '../../components/auth-ui';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const initialEmail = params.get('email') ?? '';
  const { refresh } = useAuth();
  const [email, setEmail] = useState(initialEmail);
  const [emailInput, setEmailInput] = useState(initialEmail);
  const [sent, setSent] = useState(Boolean(initialEmail));
  const [state, setState] = useState<'working' | 'ok' | 'error' | 'form'>('form');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    setState('working');
    api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => setState('ok'))
      .catch((err) => {
        setState('error');
        setMessage(errorMessage(err));
      });
  }, [token]);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api('/auth/resend-verification', { method: 'POST', body: { email: emailInput } });
      setEmail(emailInput);
      setSent(true);
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (code: string) => {
    setBusy(true);
    setMessage('');
    try {
      await api('/auth/verify-email', { method: 'POST', body: { email, code } });
      await refresh();
      setState('ok');
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (state === 'working') {
    return (
      <AuthShell title="Verifying your email" subtitle="Hang tight, this only takes a moment.">
        <p className="muted">Verifying your email…</p>
      </AuthShell>
    );
  }

  if (state === 'ok') {
    return (
      <AuthShell title="Email verified" subtitle="Your account is fully activated.">
        <Alert kind="ok">Your email is verified.</Alert>
        <Link className="btn primary block" to="/">
          Go to Postroom
        </Link>
      </AuthShell>
    );
  }

  if (state === 'error') {
    return (
      <AuthShell title="Verification failed" subtitle="The link may have expired or already been used.">
        <Alert>{message}</Alert>
        <Link className="btn primary block" to="/verify-email">
          Enter a code instead
        </Link>
        <div className="auth-foot">
          <p>
            <Link to="/login">Back to sign in</Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  if (!sent) {
    return (
      <AuthShell title="Verify your email" subtitle="Enter your email and we'll send you a 6-digit code.">
        {message ? <Alert>{message}</Alert> : null}
        <form onSubmit={sendCode}>
          <div className="fld">
            <label className="lbl" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
            />
          </div>
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
        </form>
        <div className="auth-foot">
          <p>
            <Link to="/login">Back to sign in</Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Enter your code" subtitle={`We sent a 6-digit code to ${maskEmail(email)}.`}>
      {message ? <Alert>{message}</Alert> : null}
      <OtpInput onComplete={(code) => void verify(code)} disabled={busy} autoFocus />
      <ResendTimer
        initialWait={60}
        onResend={() => api('/auth/resend-verification', { method: 'POST', body: { email } })}
      />
      <div className="auth-foot">
        <p>
          <Link to="/">Skip for now</Link>
        </p>
      </div>
    </AuthShell>
  );
}
