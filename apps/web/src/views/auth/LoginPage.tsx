'use client';

import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '../../lib/router';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../lib/api';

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
        <div className="brand">
          <i>P</i>Postroom
        </div>
        <div>
          <h1 style={{ fontSize: 22 }}>Sign in</h1>
          <p className="sub">Manage every client, platform and post in one place.</p>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <form onSubmit={submit}>
          <div className="fld">
            <label className="lbl" htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn primary block" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="auth-foot">
          <p><Link to="/forgot-password">Forgot password?</Link></p>
          <p>New to Postroom? <Link to="/register">Create an account</Link></p>
        </div>
      </div>
    </div>
  );
}
