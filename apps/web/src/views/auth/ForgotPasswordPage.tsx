'use client';

import { useState, type FormEvent } from 'react';
import { Link } from '../../lib/router';
import { api, errorMessage } from '../../lib/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setSent(true);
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
        <h1 style={{ fontSize: 22 }}>Reset your password</h1>
        {sent ? (
          <p className="form-ok">If an account exists for that email, a reset link has been sent. Check your inbox.</p>
        ) : (
          <>
            {error ? <p className="form-error">{error}</p> : null}
            <form onSubmit={submit}>
              <div className="fld">
                <label className="lbl" htmlFor="email">Email</label>
                <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <button className="btn primary block" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
            </form>
          </>
        )}
        <div className="auth-foot"><Link to="/login">Back to sign in</Link></div>
      </div>
    </div>
  );
}
