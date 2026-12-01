import type { LedgerEntry } from './ledgerEntry.js';
import type { TransactionType } from './transactionType.js';

export type Transaction = {
  publicId: string;
  type: TransactionType;
  metadata: Record<string, unknown> | null;
  /**
   * Public id of the original transaction, when this one is a REFUND or a
   * REVERSAL (stored in `transactions.reversal_of`).
   */
  reversalOf: string | null;
  entries: LedgerEntry[];
  createdAt: Date;
};
