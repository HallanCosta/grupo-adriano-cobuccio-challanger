import type { LedgerEntry } from './ledgerEntry.js';
import type { TransactionType } from './transactionType.js';

export type Transaction = {
  publicId: string;
  type: TransactionType;
  metadata: Record<string, unknown> | null;
  entries: LedgerEntry[];
  createdAt: Date;
};
