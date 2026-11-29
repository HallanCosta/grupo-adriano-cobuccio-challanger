export const AccountType = {
  /** A user's wallet. Created together with the user at registration. */
  USER_WALLET: 'USER_WALLET',
  /** System account that holds funds available to credit user wallets (deposits). */
  EXTERNAL_CASH: 'EXTERNAL_CASH',
  /** Contra-account of EXTERNAL_CASH in the opening transaction. */
  SYSTEM_EQUITY: 'SYSTEM_EQUITY',
} as const;

export type AccountType = (typeof AccountType)[keyof typeof AccountType];

/** Opening amount of EXTERNAL_CASH, in integer cents (R$ 3.000.000). */
export const SYSTEM_WALLET_OPENING_CENTS = 300_000_000n;
