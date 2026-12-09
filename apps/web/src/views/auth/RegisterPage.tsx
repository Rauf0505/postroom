'use client';

import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { AuthSession } from '../../context/AuthContext';

export function RegisterPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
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
          <h1 style={{ fontSize: 22 }}>Create your agency account</h1>
          <p className="sub">You become the workspace admin and can invite the rest of your team.</p>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <form onSubmit={submit}>
          <div className="fld">
            <label className="lbl" htmlFor="name">Your name</label>
            <input id="name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="ws">Agency / workspace name</label>
            <input id="ws" placeholder="e.g. Your Agency" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="fld">
            <label className="lbl" htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="note">At least 10 characters with upper, lower and a number.</span>
          </div>
          <button className="btn primary block" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        </form>
        <div className="auth-foot">
          <p>Already have an account? <Link to="/login">Sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
