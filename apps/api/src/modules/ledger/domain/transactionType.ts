export const TransactionType = {
  /** Seeds a system account; deposit and transfer types come later. */
  OPENING: 'OPENING',
} as const;

export type TransactionType =
  (typeof TransactionType)[keyof typeof TransactionType];
