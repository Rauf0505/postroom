'use client';

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';

/** Split-screen auth chrome: brand panel on the left, form card on the right. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth-shell">
      <aside className="auth-side">
        <div className="brand">
          <i>P</i>Postroom
        </div>
        <div className="auth-side-copy">
          <h1>Every client, platform and post in one place.</h1>
          <p>Plan campaigns, schedule content and prove results for every client you manage.</p>
          <ul className="auth-points">
            <li>Multi-client workspaces with role-based access</li>
            <li>Scheduling and publishing across every major platform</li>
            <li>Analytics your clients can trust</li>
          </ul>
        </div>
        <p className="auth-side-foot">Social media management for agencies</p>
      </aside>
      <main className="auth-panel">
        <div className="auth-card">
          <div className="auth-card-head">
            <h1>{title}</h1>
            {subtitle ? <p className="sub">{subtitle}</p> : null}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'ok' | 'info'; children: ReactNode }) {
  return (
    <div className={`alert ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="pwd">
      <input {...props} type={show ? 'text' : 'password'} />
      <button
        type="button"
        className="pwd-toggle"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
      >
        {show ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

function passwordScore(password: string): number {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 10) score++;
  if (password.length >= 14) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  return Math.min(4, score);
}

const STRENGTH_LABEL = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];

export function PasswordStrength({ password }: { password: string }) {
  const score = passwordScore(password);
  return (
    <div className="strength-wrap">
      <div className={`strength s${score}`} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      {password ? (
        <span className="strength-label" aria-live="polite">
          {STRENGTH_LABEL[score]}
        </span>
      ) : null}
    </div>
  );
}

/** Six-box one-time-code input with paste and backspace support. */
export function OtpInput({ onComplete, disabled, autoFocus }: { onComplete: (code: string) => void; disabled?: boolean; autoFocus?: boolean }) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const commit = (next: string[]) => {
    setDigits(next);
    if (next.every(Boolean)) onComplete(next.join(''));
  };

  const change = (index: number, raw: string) => {
    const char = raw.replace(/\D/g, '').slice(-1);
    if (!char) return;
    const next = [...digits];
    next[index] = char;
    commit(next);
    if (index < 5) refs.current[index + 1]?.focus();
  };

  const keyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Backspace') return;
    e.preventDefault();
    const next = [...digits];
    if (next[index]) {
      next[index] = '';
      setDigits(next);
    } else if (index > 0) {
      next[index - 1] = '';
      setDigits(next);
      refs.current[index - 1]?.focus();
    }
  };

  const paste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    text.split('').forEach((c, i) => {
      next[i] = c;
    });
    commit(next);
    refs.current[Math.min(text.length, 5)]?.focus();
  };

  return (
    <div className="otp" role="group" aria-label="6-digit code">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={digit}
          onChange={(e) => change(i, e.target.value)}
          onKeyDown={(e) => keyDown(i, e)}
          onPaste={paste}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
        />
      ))}
    </div>
  );
}

/** Resend button with a cooldown countdown. */
export function ResendTimer({
  onResend,
  initialWait = 0,
  label = 'Resend code',
}: {
  onResend: () => Promise<unknown> | unknown;
  initialWait?: number;
  label?: string;
}) {
  const [left, setLeft] = useState(initialWait);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((v) => v - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  const resend = async () => {
    setBusy(true);
    setError('');
    try {
      await onResend();
      setLeft(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend the code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="resend-row">
      <span>{error || "Didn't get the code?"}</span>
      <button type="button" className="link-btn" onClick={() => void resend()} disabled={busy || left > 0}>
        {left > 0 ? `${label} in ${left}s` : label}
      </button>
    </div>
  );
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return email;
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(user.length - 1, 3))}@${domain}`;
}
