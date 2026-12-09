import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => json({ status: 'ok', service: 'postroom', time: new Date().toISOString() }));
}
