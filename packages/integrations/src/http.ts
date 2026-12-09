import { ProviderError } from './types';

const DEFAULT_TIMEOUT_MS = 30_000;

export interface HttpOptions extends Omit<RequestInit, 'signal'> {
  timeoutMs?: number;
  provider?: string;
}

export interface HttpResponse<T> {
  status: number;
  data: T;
  headers: Headers;
}

/**
 * Minimal fetch wrapper that maps HTTP failures onto ProviderError categories.
 * Error messages are sanitized: they never include request headers or tokens.
 */
export async function httpJson<T = unknown>(url: string, options: HttpOptions = {}): Promise<HttpResponse<T>> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, provider, ...init } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new ProviderError(
      aborted ? `Request to ${provider ?? 'provider'} timed out.` : `Network error contacting ${provider ?? 'provider'}.`,
      'NETWORK',
      true,
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    throw toProviderError(res, data, provider);
  }
  return { status: res.status, data: data as T, headers: res.headers };
}

function toProviderError(res: Response, data: unknown, provider?: string): ProviderError {
  const status = res.status;
  const retryAfter = Number(res.headers.get('retry-after')) || undefined;
  const requestId = res.headers.get('x-request-id') ?? res.headers.get('x-fb-trace-id') ?? undefined;
  let detail = '';
  if (data && typeof data === 'object') {
    const obj = data as Record<string, any>;
    const err = obj.error;
    if (typeof err === 'string') detail = err;
    else if (err && typeof err === 'object') detail = String(err.message ?? err.error_user_msg ?? err.type ?? '');
    else if (obj.message) detail = String(obj.message);
  } else if (typeof data === 'string') {
    detail = data.slice(0, 300);
  }
  const prefix = `${provider ?? 'Provider'} error (HTTP ${status})`;
  const message = detail ? `${prefix}: ${sanitize(detail)}` : prefix;

  let category: ProviderError['category'] = 'PROVIDER_ERROR';
  if (status === 401) category = 'AUTH';
  else if (status === 403 || status === 402) category = 'PERMISSION';
  else if (status === 400 || status === 404 || status === 422) category = 'VALIDATION';
  else if (status === 429) category = 'RATE_LIMIT';

  const retryable = status === 429 || status >= 500 || status === 408;
  return new ProviderError(message, category, retryable, status, retryAfter, requestId);
}

function sanitize(message: string): string {
  return message
    .replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[redacted]')
    .slice(0, 500);
}

export function formEncode(data: Record<string, string | number | boolean | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) params.set(k, String(v));
  }
  return params.toString();
}

export function withQuery(url: string, params: Record<string, string | number | boolean | undefined>): string {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) u.searchParams.set(k, String(v));
  }
  return u.toString();
}

export function base64UrlEncode(input: Uint8Array): string {
  return Buffer.from(input).toString('base64url');
}

/** PKCE S256 challenge from a verifier. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/** Fetches bytes for upload-based provider APIs with a hard size cap. */
export async function fetchBytes(url: string, maxBytes: number, timeoutMs = 60_000): Promise<{ bytes: Buffer; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new ProviderError(`Could not fetch media for upload (HTTP ${res.status}).`, 'PROVIDER_ERROR', res.status >= 500);
    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength && contentLength > maxBytes) {
      throw new ProviderError(`Media is too large to upload (${contentLength} bytes, max ${maxBytes}).`, 'VALIDATION', false);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new ProviderError(`Media is too large to upload (max ${maxBytes} bytes).`, 'VALIDATION', false);
    }
    return { bytes: buffer, contentType: res.headers.get('content-type') ?? 'application/octet-stream' };
  } finally {
    clearTimeout(timer);
  }
}
