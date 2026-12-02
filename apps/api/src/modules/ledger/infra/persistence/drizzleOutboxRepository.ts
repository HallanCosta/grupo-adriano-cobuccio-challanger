import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { type SQL, and, asc, count, eq, lte, sql } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import {
  type Database,
  toDatabaseTransaction,
} from '@/shared/infra/database/database.js';
import { outboxEvents } from '@/shared/infra/database/schema.js';
import type { OutboxEvent } from '@/modules/ledger/domain/outboxEvent.js';
import {
  type DeadOutboxEventInput,
  type EnqueueOutboxEventInput,
  OutboxRepository,
  type RetryOutboxEventInput,
} from '@/modules/ledger/domain/ports/outboxRepository.js';

/** Postgres interval of `ms` milliseconds after the transaction's now(). */
const nowPlus = (ms: number): SQL =>
  sql`now() + make_interval(secs => ${ms / 1000}::double precision)`;

/** Keeps `last_error` readable in the table and in logs. */
const MAX_ERROR_LENGTH = 1_000;

@Injectable()
export class DrizzleOutboxRepository extends OutboxRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {
    super();
  }

  async enqueue(
    input: EnqueueOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void> {
    await toDatabaseTransaction(tx)
      .insert(outboxEvents)
      .values({
        type: input.type,
        payload: input.payload,
        availableAt: nowPlus(input.delayMs),
      });
  }

  async claimDue(
    limit: number,
    tx: TransactionContext,
  ): Promise<OutboxEvent[]> {
    const rows = await toDatabaseTransaction(tx)
      .select({
        id: outboxEvents.id,
        type: outboxEvents.type,
        payload: outboxEvents.payload,
        attempts: outboxEvents.attempts,
      })
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.status, 'PENDING'),
          lte(outboxEvents.availableAt, sql`now()`),
        ),
      )
      .orderBy(asc(outboxEvents.availableAt), asc(outboxEvents.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    return rows;
  }

  async markProcessed(id: bigint, tx: TransactionContext): Promise<void> {
    await toDatabaseTransaction(tx)
      .update(outboxEvents)
      .set({ status: 'PROCESSED', processedAt: sql`now()` })
      .where(eq(outboxEvents.id, id));
  }

  async scheduleRetry(
    id: bigint,
    input: RetryOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void> {
    await toDatabaseTransaction(tx)
      .update(outboxEvents)
      .set({
        attempts: input.attempts,
        lastError: input.error.slice(0, MAX_ERROR_LENGTH),
        availableAt: nowPlus(input.delayMs),
      })
      .where(eq(outboxEvents.id, id));
  }

  async markDead(
    id: bigint,
    input: DeadOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void> {
    await toDatabaseTransaction(tx)
      .update(outboxEvents)
      .set({
        status: 'DEAD',
        attempts: input.attempts,
        lastError: input.error.slice(0, MAX_ERROR_LENGTH),
        processedAt: sql`now()`,
      })
      .where(eq(outboxEvents.id, id));
  }

  async countPending(): Promise<number> {
    const rows = await this.db
      .select({ total: count() })
      .from(outboxEvents)
      .where(eq(outboxEvents.status, 'PENDING'));
    return rows[0]?.total ?? 0;
  }
}
