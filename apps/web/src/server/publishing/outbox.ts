import { Prisma } from '@postroom/database';

export const PUBLISH_EVENT = 'publish.target';

export interface PublishEventPayload {
  targetId: string;
  postId: string;
  revision: number;
}

/** Writes a queue intent in the same transaction as the state change. */
export async function enqueuePublish(
  tx: Prisma.TransactionClient,
  input: { targetId: string; postId: string; revision: number; availableAt: Date },
): Promise<void> {
  const payload: PublishEventPayload = { targetId: input.targetId, postId: input.postId, revision: input.revision };
  await tx.outboxEvent.create({
    data: {
      type: PUBLISH_EVENT,
      aggregateType: 'PostTarget',
      aggregateId: input.targetId,
      payload: payload as unknown as Prisma.InputJsonValue,
      availableAt: input.availableAt,
    },
  });
}
