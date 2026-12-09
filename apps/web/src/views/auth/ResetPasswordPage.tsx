'use client';

import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';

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

  return (
    <div className="auth-wrap">
      <div className="card auth-card">
        <div className="brand"><i>P</i>Postroom</div>
        <h1 style={{ fontSize: 22 }}>Choose a new password</h1>
        {!token ? (
          <p className="form-error">This link is missing its token. Request a new reset email.</p>
        ) : done ? (
          <>
            <p className="form-ok">Password updated. All existing sessions were signed out.</p>
            <Link className="btn primary block" to="/login">Sign in</Link>
          </>
        ) : (
          <>
            {error ? <p className="form-error">{error}</p> : null}
            <form onSubmit={submit}>
              <div className="fld">
                <label className="lbl" htmlFor="np">New password</label>
                <input id="np" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="fld">
                <label className="lbl" htmlFor="cp">Confirm password</label>
                <input id="cp" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              <button className="btn primary block" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
            </form>
          </>
        )}
        <div className="auth-foot"><Link to="/login">Back to sign in</Link></div>
      </div>
    </div>
  );
}
