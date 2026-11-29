import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';

export type ReserveIdempotencyKeyInput = {
  userId: string;
  key: string;
  requestHash: string;
};

export type ReservedIdempotencyKey =
  | { outcome: 'acquired'; id: bigint }
  | { outcome: 'replay'; transactionPublicId: string };

export abstract class IdempotencyKeyRepository {
  /**
   * Claims `(userId, key)` inside the open transaction, or waits for a
   * concurrent claim with the same key and returns the original transaction.
   * Throws when the key was already used with a different payload.
   */
  abstract reserve(
    input: ReserveIdempotencyKeyInput,
    tx: TransactionContext,
  ): Promise<ReservedIdempotencyKey>;

  abstract attachTransaction(
    id: bigint,
    transactionPublicId: string,
    tx: TransactionContext,
  ): Promise<void>;
}
