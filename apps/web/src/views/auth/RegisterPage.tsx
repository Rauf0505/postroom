'use client';

import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { AuthSession } from '../../context/AuthContext';
import { Alert, AuthShell, OtpInput, PasswordInput, PasswordStrength, ResendTimer, maskEmail } from '../../components/auth-ui';

export function RegisterPage() {
  const { setSession, refresh } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api<AuthSession & { verificationRequired: boolean }>('/auth/register', {
        method: 'POST',
        body: { name, email, password, workspaceName: workspaceName || undefined },
      });
      setSession({ user: res.user, workspace: res.workspace });
      setStep('code');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (code: string) => {
    setBusy(true);
    setError('');
    try {
      await api('/auth/verify-email', { method: 'POST', body: { email, code } });
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'code') {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a 6-digit code to ${maskEmail(email)}. Enter it to activate your account.`}>
        {error ? <Alert>{error}</Alert> : null}
        <OtpInput onComplete={(code) => void verify(code)} disabled={busy} autoFocus />
        <ResendTimer
          initialWait={60}
          onResend={() => api('/auth/resend-verification', { method: 'POST', body: { email } })}
        />
        <button type="button" className="btn primary block" disabled={busy} onClick={() => navigate('/', { replace: true })}>
          Continue without verifying
        </button>
        <div className="auth-foot">
          <p>
            Wrong email?{' '}
            <button type="button" className="link-btn" onClick={() => setStep('form')}>
              Go back
            </button>
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Create your agency account" subtitle="You become the workspace admin and can invite the rest of your team.">
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit}>
        <div className="fld">
          <label className="lbl" htmlFor="name">
            Your name
          </label>
          <input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="ws">
            Agency / workspace name
          </label>
          <input id="ws" placeholder="e.g. Your Agency" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} />
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@agency.com"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="fld">
          <label className="lbl" htmlFor="password">
            Password
          </label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <PasswordStrength password={password} />
          <span className="note">At least 10 characters with upper, lower and a number.</span>
        </div>
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
      <div className="auth-foot">
        <p>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </AuthShell>
  );
}
