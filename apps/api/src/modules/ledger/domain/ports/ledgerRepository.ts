import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import type { LedgerPosting } from '@/modules/ledger/domain/posting.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import type { TransactionType } from '@/modules/ledger/domain/transactionType.js';

export type PostTransactionInput = {
  type: TransactionType;
  postings: LedgerPosting[];
  metadata?: Record<string, unknown> | null;
};

export abstract class LedgerRepository {
  /**
   * Posts a balanced two-entry transaction inside an already open
   * `UnitOfWork`: locks the accounts in stable order, computes each
   * `balance_after` from the last entry, and inserts both entries together.
   */
  abstract post(
    input: PostTransactionInput,
    tx: TransactionContext,
  ): Promise<Transaction>;
}
