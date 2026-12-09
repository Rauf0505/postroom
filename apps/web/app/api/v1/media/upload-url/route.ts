import { mediaUploadUrlSchema } from '@postroom/shared';
import { mediaService } from '@/server/services/media';
import { requireAuth } from '@/server/auth-context';
import { json, parseBody, readJson, route } from '@/server/http';

export function POST(req: Request) {
  return route(req, async () => {
    const auth = await requireAuth(req);
    const input = parseBody(mediaUploadUrlSchema, await readJson(req));
    return json(await mediaService.uploadUrl(auth, input), 201);
  });
}
