export type SettlementConfig = {
  /** Delay before deferred settlement runs, in milliseconds. */
  delayMs: number;
};

export const SETTLEMENT_CONFIG = Symbol('SETTLEMENT_CONFIG');

/** Default delay that makes the reversal visible after the debit in the extrato. */
export const DEFAULT_SIMULATED_SETTLEMENT_DELAY_MS = 4_000;

/** Reads `SIMULATED_SETTLEMENT_DELAY_MS` (integer >= 0). Defaults to 4000. */
export const loadSettlementConfig = (
  env: NodeJS.ProcessEnv = process.env,
): SettlementConfig => {
  const raw = env.SIMULATED_SETTLEMENT_DELAY_MS;
  if (raw === undefined || raw === '') {
    return { delayMs: DEFAULT_SIMULATED_SETTLEMENT_DELAY_MS };
  }
  const delayMs = Number(raw);
  if (!Number.isInteger(delayMs) || delayMs < 0) {
    throw new Error(
      'SIMULATED_SETTLEMENT_DELAY_MS must be an integer number of milliseconds >= 0.',
    );
  }
  return { delayMs };
};
