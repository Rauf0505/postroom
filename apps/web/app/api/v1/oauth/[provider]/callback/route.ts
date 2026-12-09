import { NextResponse } from 'next/server';
import { oauthService } from '@/server/services/oauth';
import { route } from '@/server/http';

interface Ctx {
  params: Promise<{ provider: string }>;
}

/** Public OAuth callback: the single-use state is the authority, not a session. */
export function GET(req: Request, ctx: Ctx) {
  return route(req, async () => {
    const { provider } = await ctx.params;
    const query: Record<string, string> = {};
    new URL(req.url).searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const url = await oauthService.handleCallback(provider, query);
    return NextResponse.redirect(url);
  });
}
