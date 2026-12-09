import { createPostSchema, postListSchema } from '@postroom/shared';
import { postsService } from '@/server/services/posts';
import { requireAuth } from '@/server/auth-context';
import { json, parseBody, parseQuery, readJson, route } from '@/server/http';

export function GET(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req, { csrf: false });
    return json(await postsService.list(auth, parseQuery(postListSchema, req.url)));
  });
}

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const input = parseBody(createPostSchema, await readJson(req));
    return json(await postsService.create(auth, input), 201);
  });
}
