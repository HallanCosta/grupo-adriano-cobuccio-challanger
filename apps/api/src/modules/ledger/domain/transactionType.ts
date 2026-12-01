export const TransactionType = {
  /** Seeds a system account. */
  OPENING: 'OPENING',
  /** Credits a USER from EXTERNAL_CASH. */
  DEPOSIT: 'DEPOSIT',
  /** Moves funds between two USER accounts. */
  TRANSFER: 'TRANSFER',
  /**
   * Returns a DEPOSIT or TRANSFER at the request of a user (the recipient).
   * Shown as "Devolução". Posted by `RefundTransaction`.
   */
  REFUND: 'REFUND',
  /**
   * The system undoes a TRANSFER that failed after it was committed
   * (inconsistency). Shown as "Reversal". Posted by `ReverseInconsistentTransfer`.
   */
  REVERSAL: 'REVERSAL',
} as const;

export type TransactionType =
  (typeof TransactionType)[keyof typeof TransactionType];

/** Transaction types that may be compensated (refunded or reversed) at most once. */
export const COMPENSABLE_TRANSACTION_TYPES = [
  TransactionType.DEPOSIT,
  TransactionType.TRANSFER,
] as const;

export type CompensableTransactionType =
  (typeof COMPENSABLE_TRANSACTION_TYPES)[number];

export const isCompensableTransactionType = (
  type: TransactionType,
): type is CompensableTransactionType =>
  COMPENSABLE_TRANSACTION_TYPES.some((candidate) => candidate === type);

/** Types of the transaction that compensates an original (linked by `reversal_of`). */
export type CompensationType =
  | typeof TransactionType.REFUND
  | typeof TransactionType.REVERSAL;

export const isCompensationType = (
  type: TransactionType,
): type is CompensationType =>
  type === TransactionType.REFUND || type === TransactionType.REVERSAL;
