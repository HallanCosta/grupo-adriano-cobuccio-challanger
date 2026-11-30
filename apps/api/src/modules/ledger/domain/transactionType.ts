export const TransactionType = {
  /** Seeds a system account. */
  OPENING: 'OPENING',
  /** Credits a USER from EXTERNAL_CASH. */
  DEPOSIT: 'DEPOSIT',
  /** Moves funds between two USER accounts. */
  TRANSFER: 'TRANSFER',
  /** Undoes a DEPOSIT or TRANSFER with opposite entries. */
  REVERSAL: 'REVERSAL',
} as const;

export type TransactionType =
  (typeof TransactionType)[keyof typeof TransactionType];

/** Transaction types that may be reversed at most once. */
export const REVERSIBLE_TRANSACTION_TYPES = [
  TransactionType.DEPOSIT,
  TransactionType.TRANSFER,
] as const;

export type ReversibleTransactionType =
  (typeof REVERSIBLE_TRANSACTION_TYPES)[number];

export const isReversibleTransactionType = (
  type: TransactionType,
): type is ReversibleTransactionType =>
  REVERSIBLE_TRANSACTION_TYPES.some((candidate) => candidate === type);
