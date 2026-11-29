export const TransactionType = {
  /** Seeds a system account. */
  OPENING: 'OPENING',
  /** Credits a USER_WALLET from EXTERNAL_CASH. */
  DEPOSIT: 'DEPOSIT',
} as const;

export type TransactionType =
  (typeof TransactionType)[keyof typeof TransactionType];
