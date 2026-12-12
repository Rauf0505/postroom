'use client';

import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '../../lib/router';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/api';
import { Alert, AuthShell, PasswordInput } from '../../components/auth-ui';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
      // Unverified users still get in; the app shell shows a verify banner.
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to manage your clients, calendar and posts.">
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit}>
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
          <div className="fld-head">
            <label className="lbl" htmlFor="password">
              Password
            </label>
            <Link className="mini-link" to="/forgot-password">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            placeholder="Your password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <button className="btn primary block" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <div className="auth-foot">
        <p>
          New to Postroom? <Link to="/register">Create an account</Link>
        </p>
      </div>
    </AuthShell>
  );
}
