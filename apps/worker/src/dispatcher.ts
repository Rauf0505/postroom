import { Prisma, getPrisma } from '@postroom/database';
import { env } from './env';
import { logger } from './logger';
import { getQueue } from './queues';

const BATCH = 25;

/**
 * Transactional outbox dispatcher. Postgres rows are the source of truth;
 * this loop moves committed intents into BullMQ. Deterministic job ids make
 * re-dispatch safe: a duplicate add is ignored while the job still exists.
 */
export class OutboxDispatcher {
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly prisma = getPrisma();

  start(): void {
    this.running = true;
    void this.tick();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (!this.running) return;
    this.timer = setTimeout(() => void this.tick(), env().OUTBOX_POLL_MS);
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    try {
      await this.dispatchBatch();
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'outbox dispatch failed');
    } finally {
      this.schedule();
    }
  }

  /** Runs one dispatch pass. Exposed for tests; the loop calls it on a timer. */
  async dispatchOnce(): Promise<number> {
    return this.dispatchBatch();
  }

  private async dispatchBatch(): Promise<number> {
    const queue = getQueue();
    let dispatched = 0;
    await this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<Array<{ id: string; payload: unknown; available_at: Date }>>(Prisma.sql`
          SELECT id, payload, "availableAt" AS available_at
          FROM "OutboxEvent"
          WHERE status = 'PENDING' AND "availableAt" <= now()
          ORDER BY "availableAt" ASC
          LIMIT ${BATCH}
          FOR UPDATE SKIP LOCKED
        `);
        for (const row of rows) {
          const delay = Math.max(0, new Date(row.available_at).getTime() - Date.now());
          const payload = row.payload as Record<string, unknown>;
          const jobName = payload.mode === 'check' ? 'check.target' : 'publish.target';
          await queue.add(jobName, payload, { jobId: row.id, delay });
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: { status: 'DISPATCHED', dispatchedAt: new Date(), attempts: { increment: 1 } },
          });
          dispatched++;
        }
      },
      { timeout: 20_000 },
    );
    if (dispatched) logger.info({ dispatched }, 'outbox dispatched');
    return dispatched;
  }
}
