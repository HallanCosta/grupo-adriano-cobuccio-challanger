import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import type {
  OutboxEvent,
  OutboxEventType,
} from '@/modules/ledger/domain/outboxEvent.js';

export type EnqueueOutboxEventInput = {
  type: OutboxEventType;
  payload: Record<string, unknown>;
  /** The row becomes due this many milliseconds after the commit time. */
  delayMs: number;
};

export type RetryOutboxEventInput = {
  attempts: number;
  error: string;
  delayMs: number;
};

export type DeadOutboxEventInput = {
  attempts: number;
  error: string;
};

/**
 * Transactional outbox. `enqueue` runs in the caller's UnitOfWork, so the
 * event commits (or rolls back) together with the change that produced it.
 */
export abstract class OutboxRepository {
  abstract enqueue(
    input: EnqueueOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void>;

  /**
   * Locks up to `limit` due PENDING rows for the caller's transaction,
   * skipping rows another worker already holds (FOR UPDATE SKIP LOCKED).
   */
  abstract claimDue(
    limit: number,
    tx: TransactionContext,
  ): Promise<OutboxEvent[]>;

  abstract markProcessed(id: bigint, tx: TransactionContext): Promise<void>;

  abstract scheduleRetry(
    id: bigint,
    input: RetryOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void>;

  abstract markDead(
    id: bigint,
    input: DeadOutboxEventInput,
    tx: TransactionContext,
  ): Promise<void>;

  /** PENDING rows, due or not (for the pending gauge). */
  abstract countPending(): Promise<number>;
}
