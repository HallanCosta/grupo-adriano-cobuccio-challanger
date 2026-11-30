import type { AccountType } from './accountType.js';

export type Account = {
  publicId: string;
  /** `null` for system accounts such as EXTERNAL_CASH and SYSTEM_EQUITY. */
  userId: string | null;
  type: AccountType;
  accountNumber: string;
  createdAt: Date;
};
