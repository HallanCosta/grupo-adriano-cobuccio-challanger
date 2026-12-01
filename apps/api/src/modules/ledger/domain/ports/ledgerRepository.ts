import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import type { LedgerPosting } from '@/modules/ledger/domain/posting.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import type { TransactionType } from '@/modules/ledger/domain/transactionType.js';

export type AccountMovement = {
  transactionPublicId: string;
  type: TransactionType;
  metadata: Record<string, unknown> | null;
  /** Signed integer cents on this account. */
  amount: bigint;
  balanceAfter: bigint;
  createdAt: Date;
  /** Public id of the original transaction, when this movement is a REFUND or REVERSAL. */
  reversalOf: string | null;
  /** True when this original movement was refunded by a user (REFUND). */
  refunded: boolean;
  /** True when this original movement was reversed by the system (REVERSAL). */
  reversed: boolean;
};

export type FindByPublicIdOptions = {
  forUpdate?: boolean;
};

export type AccountMovementCursor = {
  createdAt: Date;
  entryId: bigint;
};

export type AccountMovementPage = {
  movements: AccountMovement[];
  nextCursor: AccountMovementCursor | null;
};

export type PostTransactionInput = {
  type: TransactionType;
  postings: LedgerPosting[];
  metadata?: Record<string, unknown> | null;
  /** Public id of the original transaction, when type is REFUND or REVERSAL. */
  reversalOf?: string;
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

  abstract findByPublicId(
    publicId: string,
    tx?: TransactionContext,
    options?: FindByPublicIdOptions,
  ): Promise<Transaction | null>;

  /** The REFUND or REVERSAL that compensates `originalPublicId`, if any. */
  abstract findCompensationOf(
    originalPublicId: string,
    tx?: TransactionContext,
  ): Promise<Transaction | null>;

  abstract findRecentForAccount(
    accountPublicId: string,
    limit: number,
    tx?: TransactionContext,
  ): Promise<AccountMovement[]>;

  /**
   * Keyset page of movements for an account, newest first
   * (`created_at` desc, then internal entry `id` desc).
   */
  abstract findPageForAccount(
    accountPublicId: string,
    options: { limit: number; cursor?: AccountMovementCursor },
    tx?: TransactionContext,
  ): Promise<AccountMovementPage>;
}
