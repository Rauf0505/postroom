import { NextResponse } from 'next/server';
import { z, ZodTypeAny } from 'zod';
import { Prisma } from '@postroom/database';
import { ApiError, BadRequestError, ConflictError, NotFoundError } from './errors';

export interface RouteMeta {
  requestId: string;
  ip: string;
  userAgent?: string;
}

/**
 * Wraps a route handler: request id, uniform error envelope and safe logging.
 * Unknown errors never leak stack traces or request bodies to the client.
 */
export async function route(req: Request, fn: (meta: RouteMeta) => Promise<Response>): Promise<Response> {
  const requestId = req.headers.get('x-request-id')?.slice(0, 100) || crypto.randomUUID();
  const forwarded = req.headers.get('x-forwarded-for');
  const meta: RouteMeta = {
    requestId,
    ip: forwarded?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown',
    userAgent: req.headers.get('user-agent')?.slice(0, 250),
  };
  try {
    const res = await fn(meta);
    res.headers.set('x-request-id', requestId);
    return res;
  } catch (err) {
    let status = 500;
    let error = 'Internal Server Error';
    let message: string | string[] = 'An unexpected error occurred.';
    if (err instanceof ApiError) {
      status = err.status;
      message = (err.details as string | string[]) ?? err.message;
      error = status === 400 ? 'Validation Failed' : err.name.replace(/Error$/, '');
    } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        status = 409;
        error = 'Conflict';
        message = 'That record already exists.';
      } else if (err.code === 'P2025') {
        status = 404;
        error = 'Not Found';
        message = 'Record not found.';
      }
    }
    if (status >= 500) {
      console.error(`[${requestId}] ${(err as Error)?.name}: ${(err as Error)?.message}`);
    }
    const res = NextResponse.json({ statusCode: status, error, message, requestId }, { status });
    res.headers.set('x-request-id', requestId);
    return res;
  }
}

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new BadRequestError('Invalid JSON body.');
  }
}

/** Validates with zod, converting issues into a 400 with readable messages. */
export function parseBody<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const messages = result.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
    throw new BadRequestError(messages);
  }
  return result.data;
}

export function parseQuery<S extends ZodTypeAny>(schema: S, url: string): z.infer<S> {
  const params: Record<string, string> = {};
  new URL(url).searchParams.forEach((v, k) => {
    params[k] = v;
  });
  return parseBody(schema, params);
}

export function ensure(condition: unknown, message: string, kind: 'bad' | 'conflict' | 'notfound' = 'bad'): void {
  if (condition) return;
  if (kind === 'conflict') throw new ConflictError(message);
  if (kind === 'notfound') throw new NotFoundError(message);
  throw new BadRequestError(message);
}
