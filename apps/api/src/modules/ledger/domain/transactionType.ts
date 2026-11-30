export const TransactionType = {
  /** Seeds a system account. */
  OPENING: 'OPENING',
  /** Credits a USER from EXTERNAL_CASH. */
  DEPOSIT: 'DEPOSIT',
  /** Moves funds between two USER accounts. */
  TRANSFER: 'TRANSFER',
} as const;

export type TransactionType =
  (typeof TransactionType)[keyof typeof TransactionType];
