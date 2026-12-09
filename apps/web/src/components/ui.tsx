'use client';

import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PLATFORM_CAPABILITIES, type Provider } from '@postroom/shared';
import { POST_STATUS_LABEL, TARGET_STATUS_LABEL, providerLabel, providerShort, statusClass } from '../lib/format';

const ICONS: Record<string, ReactNode> = {
  dash: <><path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  brief: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.7-3.6 3.4-5.5 6.5-5.5s5.8 1.9 6.5 5.5" /><path d="M16 5a3.2 3.2 0 0 1 0 6.2M18 14.8c2 .6 3.3 2.3 3.5 5.2" /></>,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />,
  up: <path d="M12 16V5M7 9l5-5 5 5M5 20h14" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.3 21a2 2 0 0 0 3.4 0" /></>,
  check: <path d="M20 6L9 17l-5-5" />,
  alert: <><path d="M12 3l10 18H2z" /><path d="M12 9v5M12 17.5v.5" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></>,
  external: <><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><path d="M15 3h6v6M10 14L21 3" /></>,
};

export function Icon({ name, size = 18 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name] ?? null}
    </svg>
  );
}

export function Avatar({ name, hue, lg }: { name: string; hue: number; lg?: boolean }) {
  return (
    <span className={`av${lg ? ' lg' : ''}`} style={{ '--h': hue } as CSSProperties} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export function PlatformChip({ provider, story, label }: { provider: Provider; story?: boolean; label?: boolean }) {
  const caps = PLATFORM_CAPABILITIES[provider];
  return (
    <span className="pchip" style={{ '--c': `var(${caps?.colorVar ?? '--p-fb'})` } as CSSProperties}>
      <b>{caps?.short ?? provider.slice(0, 2)}</b>
      {label === false ? null : `${providerLabel(provider)}${story ? ' Story' : ''}`}
    </span>
  );
}

export function StatusPill({ status, target }: { status: string; target?: boolean }) {
  const label = target ? TARGET_STATUS_LABEL[status] ?? status : POST_STATUS_LABEL[status] ?? status;
  return <span className={`pill st-${statusClass(status)}`}>{label}</span>;
}

export function Dot({ status }: { status: string }) {
  return <span className={`dot ${status.toLowerCase()}`} title={status} />;
}

export function Seg<T extends string | number>({
  value,
  options,
  onChange,
  small,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  small?: boolean;
  label?: string;
}) {
  return (
    <div className={`seg${small ? ' sm' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={value === o.value ? 'on' : ''} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Sparkline({ points, width = 96, height = 28 }: { points: number[]; width?: number; height?: number }) {
  if (!points.length) return <span className="muted small">No data</span>;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const coords = points.map((v, i) => {
    const x = points.length === 1 ? width / 2 : (i * (width - 4)) / (points.length - 1) + 2;
    const y = height - 3 - ((v - min) / span) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const last = coords[coords.length - 1].split(',');
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={coords.join(' ')} fill="none" stroke="var(--accent)" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.6} fill="var(--accent)" />
    </svg>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  footer,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div id="modal" className="open">
      <div className="scrim" onClick={onClose} />
      <div className="dlg" role="dialog" aria-modal="true" aria-label={title}>
        <div className="inline-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <h2>{title}</h2>
          <button className="btn sm ghost" type="button" onClick={onClose} aria-label="Close">
            <Icon name="x" size={16} />
          </button>
        </div>
        {children}
        {footer ? <div className="acts">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
