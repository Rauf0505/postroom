import { z } from 'zod';
import { isValidIanaTimezone } from '@postroom/shared';
import { prisma } from '@/server/prisma';
import { requireCapability } from '@/server/auth-context';
import { BadRequestError } from '@/server/errors';
import { json, parseBody, readJson, route } from '@/server/http';

const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
});

export function PATCH(req: Request) {
  return route(req, async () => {
    const auth = await requireCapability(req, 'manageWorkspace');
    const input = parseBody(updateWorkspaceSchema, await readJson(req));
    if (input.timezone && !isValidIanaTimezone(input.timezone)) throw new BadRequestError('Invalid IANA timezone.');
    const workspace = await prisma.workspace.update({ where: { id: auth.workspace.id }, data: input });
    return json({ id: workspace.id, name: workspace.name, timezone: workspace.timezone });
  });
}
