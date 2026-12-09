import { teamService } from '@/server/services/team';
import { json, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const token = new URL(req.url).searchParams.get('token') ?? '';
    return json(await teamService.preview(token));
  });
}
