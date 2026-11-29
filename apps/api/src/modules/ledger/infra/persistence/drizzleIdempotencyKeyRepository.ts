import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import { toDatabaseTransaction } from '@/shared/infra/database/database.js';
import {
  idempotencyKeys,
  transactions,
} from '@/shared/infra/database/schema.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import {
  IdempotencyKeyRepository,
  type ReserveIdempotencyKeyInput,
  type ReservedIdempotencyKey,
} from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';

@Injectable()
export class DrizzleIdempotencyKeyRepository extends IdempotencyKeyRepository {
  async reserve(
    input: ReserveIdempotencyKeyInput,
    tx: TransactionContext,
  ): Promise<ReservedIdempotencyKey> {
    const conn = toDatabaseTransaction(tx);

    const inserted = await conn
      .insert(idempotencyKeys)
      .values({
        userId: input.userId,
        key: input.key,
        requestHash: input.requestHash,
      })
      .onConflictDoNothing({
        target: [idempotencyKeys.userId, idempotencyKeys.key],
      })
      .returning({ id: idempotencyKeys.id });

    const acquired = inserted[0];
    if (acquired) {
      return { outcome: 'acquired', id: acquired.id };
    }

    // Lock only the key row. FOR UPDATE cannot target the nullable side of a
    // LEFT JOIN to transactions, so the public_id is loaded in a second query.
    const existingRows = await conn
      .select({
        requestHash: idempotencyKeys.requestHash,
        transactionId: idempotencyKeys.transactionId,
      })
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, input.userId),
          eq(idempotencyKeys.key, input.key),
        ),
      )
      .for('update')
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new Error('Idempotency key disappeared after a conflict');
    }

    if (existing.requestHash !== input.requestHash) {
      throw new IdempotencyKeyConflictError();
    }

    if (!existing.transactionId) {
      throw new Error('Idempotency key was reserved without a transaction');
    }

    const transactionRows = await conn
      .select({ publicId: transactions.publicId })
      .from(transactions)
      .where(eq(transactions.id, existing.transactionId))
      .limit(1);
    const transaction = transactionRows[0];
    if (!transaction) {
      throw new Error('Transaction not found for idempotency key');
    }

    return {
      outcome: 'replay',
      transactionPublicId: transaction.publicId,
    };
  }

  async attachTransaction(
    id: bigint,
    transactionPublicId: string,
    tx: TransactionContext,
  ): Promise<void> {
    const conn = toDatabaseTransaction(tx);
    const transactionRows = await conn
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.publicId, transactionPublicId))
      .limit(1);
    const transaction = transactionRows[0];
    if (!transaction) {
      throw new Error('Transaction not found for idempotency key');
    }

    const updated = await conn
      .update(idempotencyKeys)
      .set({ transactionId: transaction.id })
      .where(eq(idempotencyKeys.id, id))
      .returning({ id: idempotencyKeys.id });

    if (!updated[0]) {
      throw new Error('Failed to attach transaction to idempotency key');
    }
  }
}
