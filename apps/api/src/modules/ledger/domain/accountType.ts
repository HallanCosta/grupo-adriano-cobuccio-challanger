export const AccountType = {
  /** A user's account. Created together with the user at registration. */
  USER: 'USER',
  /** System account that holds funds available to credit user accounts (deposits). */
  EXTERNAL_CASH: 'EXTERNAL_CASH',
  /** Contra-account of EXTERNAL_CASH in the opening transaction. */
  SYSTEM_EQUITY: 'SYSTEM_EQUITY',
  /**
   * System account `99999999-9` whose settlement always fails. Transfers to it
   * are reversed automatically, to demonstrate a reversal by inconsistency.
   */
  FAILURE_SIMULATION: 'FAILURE_SIMULATION',
} as const;

export type AccountType = (typeof AccountType)[keyof typeof AccountType];

/** Opening amount of EXTERNAL_CASH, in integer cents (R$ 3.000.000). */
export const SYSTEM_ACCOUNT_OPENING_CENTS = 300_000_000n;
