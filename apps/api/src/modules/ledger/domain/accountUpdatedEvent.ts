export const ACCOUNT_UPDATED_EVENT = 'account.updated';

export type AccountUpdatedTransactionType = 'DEPOSIT' | 'TRANSFER' | 'REFUND' | 'REVERSAL';

/**
 * Payload pushed to a single account after a ledger change commits.
 * `amount` is the signed movement for that account, in integer cents.
 */
export type AccountUpdatedEvent = {
  type: typeof ACCOUNT_UPDATED_EVENT;
  accountPublicId: string;
  transactionPublicId: string;
  transactionType: AccountUpdatedTransactionType;
  originalType?: 'DEPOSIT' | 'TRANSFER';
  amount: number;
  counterpartyName?: string;
  method?: string;
};

/** Converts integer cents held as bigint into a JSON-safe number. */
export const amountToCentsNumber = (value: bigint): number => {
  if (
    value > BigInt(Number.MAX_SAFE_INTEGER) ||
    value < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new Error('Amount exceeds the safe integer range');
  }
  return Number(value);
};
