'use client';

import { useState, type FormEvent } from 'react';
import { Link } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';
import { Alert, AuthShell, OtpInput, PasswordInput, PasswordStrength, ResendTimer, maskEmail } from '../../components/auth-ui';

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'email' | 'reset' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [unknownEmail, setUnknownEmail] = useState('');
  const [notRegistered, setNotRegistered] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api<{ ok: true; registered: boolean }>('/auth/forgot-password', { method: 'POST', body: { email } });
      if (res.registered) {
        setNotRegistered(false);
        setStep('reset');
      } else {
        setUnknownEmail(email);
        setNotRegistered(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: { email, code, password } });
      setStep('done');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'done') {
    return (
      <AuthShell title="Password updated" subtitle="All existing sessions were signed out.">
        <Alert kind="ok">You can now sign in with your new password.</Alert>
        <Link className="btn primary block" to="/login">
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  if (step === 'reset') {
    return (
      <AuthShell
        title="Enter your code"
        subtitle={`We sent a 6-digit code to ${maskEmail(email)}. Enter it and choose a new password.`}
      >
        {error ? <Alert>{error}</Alert> : null}
        <form onSubmit={reset}>
          <div className="fld">
            <span className="lbl">Reset code</span>
            <OtpInput onComplete={(value) => setCode(value)} autoFocus />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="np">
              New password
            </label>
            <PasswordInput
              id="np"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <PasswordStrength password={password} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="cp">
              Confirm password
            </label>
            <PasswordInput
              id="cp"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          <button className="btn primary block" type="submit" disabled={busy || code.length !== 6}>
            {busy ? 'Saving…' : 'Set new password'}
          </button>
        </form>
        <ResendTimer
          initialWait={60}
          onResend={() => api('/auth/forgot-password', { method: 'POST', body: { email } })}
        />
        <div className="auth-foot">
          <p>
            <button type="button" className="link-btn" onClick={() => setStep('email')}>
              Use a different email
            </button>
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a 6-digit code to verify it's you.">
      {error ? <Alert>{error}</Alert> : null}
      {notRegistered ? (
        <Alert kind="info">
          No Postroom account exists for {maskEmail(unknownEmail)}. Check the address, or{' '}
          <Link to="/register">create an account</Link>.
        </Alert>
      ) : null}
      <form onSubmit={sendCode}>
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
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Sending…' : 'Send code'}
        </button>
      </form>
      <div className="auth-foot">
        <p>
          New to Postroom? <Link to="/register">Create an account</Link>
        </p>
        <p>
          <Link to="/login">Back to sign in</Link>
        </p>
      </div>
    </AuthShell>
  );
}
