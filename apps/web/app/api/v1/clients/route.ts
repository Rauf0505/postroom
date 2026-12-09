import { NextResponse } from 'next/server';
import { createClientSchema, updateClientSchema } from '@postroom/shared';
import { clientsService } from '@/server/services/clients';
import { requireAuth, requireCapability } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await clientsService.list(auth));
  });
}

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'addClients');
    const input = parseBody(createClientSchema, await readJson(req));
    return json(await clientsService.create(auth, input), 201);
  });
}
