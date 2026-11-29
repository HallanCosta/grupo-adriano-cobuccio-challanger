export type LedgerEntry = {
  publicId: string;
  transactionPublicId: string;
  accountPublicId: string;
  /** Signed integer cents. */
  amount: bigint;
  /** Account balance immediately after this entry was applied. */
  balanceAfter: bigint;
  createdAt: Date;
};
