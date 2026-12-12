'use client';

import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';
import { Alert, AuthShell, PasswordInput, PasswordStrength } from '../../components/auth-ui';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link is incomplete" subtitle="This page needs a valid token from your reset email.">
        <Alert>This link is missing its token. Request a new reset email.</Alert>
        <Link className="btn primary block" to="/forgot-password">
          Request a new code
        </Link>
        <div className="auth-foot">
          <p>
            <Link to="/login">Back to sign in</Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Password updated" subtitle="All existing sessions were signed out.">
        <Alert kind="ok">Your password is updated. Sign in with the new one.</Alert>
        <Link className="btn primary block" to="/login">
          Sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Make it long, unique and hard to guess.">
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit}>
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
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Set new password'}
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
