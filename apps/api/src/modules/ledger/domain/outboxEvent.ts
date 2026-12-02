/** Work recorded in the transactional outbox and run by the outbox worker. */
export const OutboxEventType = {
  /** Settle a committed transfer (deferred for 99999999-9). */
  SETTLEMENT_REQUESTED: 'settlement.requested',
} as const;

export type OutboxEventType =
  (typeof OutboxEventType)[keyof typeof OutboxEventType];

export type OutboxEvent = {
  id: bigint;
  type: string;
  payload: Record<string, unknown>;
  /** Failed attempts so far. */
  attempts: number;
};

export type SettlementRequestedPayload = {
  transactionPublicId: string;
  destinationAccountNumber: string;
};

/** Returns null when the payload is not a valid `settlement.requested`. */
export const parseSettlementRequestedPayload = (
  payload: Record<string, unknown>,
): SettlementRequestedPayload | null => {
  const { transactionPublicId, destinationAccountNumber } = payload;
  if (
    typeof transactionPublicId !== 'string' ||
    typeof destinationAccountNumber !== 'string'
  ) {
    return null;
  }
  return { transactionPublicId, destinationAccountNumber };
};

export type OutboxRetryPolicy = {
  /** Attempts before a row is marked DEAD. */
  maxAttempts: number;
  /** Delay after the first failure; doubles on each later failure. */
  retryBaseMs: number;
  /** Upper bound for the backoff delay. */
  retryMaxMs: number;
};

/** Exponential backoff: base, 2×base, 4×base… capped at `retryMaxMs`. */
export const retryDelayMs = (
  attempts: number,
  policy: Pick<OutboxRetryPolicy, 'retryBaseMs' | 'retryMaxMs'>,
): number => {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(policy.retryMaxMs, policy.retryBaseMs * 2 ** exponent);
};
