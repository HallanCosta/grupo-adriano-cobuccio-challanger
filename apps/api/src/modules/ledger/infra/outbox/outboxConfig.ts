import type { OutboxRetryPolicy } from '@/modules/ledger/domain/outboxEvent.js';

export type OutboxConfig = OutboxRetryPolicy & {
  /** When false the worker does not start (e.g. a crash scenario in tests). */
  enabled: boolean;
  /** Idle wait between polls, in milliseconds. */
  pollIntervalMs: number;
  /** Rows claimed per poll. */
  batchSize: number;
};

export const OUTBOX_CONFIG = Symbol('OUTBOX_CONFIG');

export const DEFAULT_OUTBOX_CONFIG: OutboxConfig = {
  enabled: true,
  pollIntervalMs: 500,
  batchSize: 10,
  maxAttempts: 5,
  retryBaseMs: 1_000,
  retryMaxMs: 60_000,
};

const readInteger = (
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
): number => {
  const raw = env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}.`);
  }
  return value;
};

/**
 * Reads OUTBOX_WORKER_ENABLED (default true), OUTBOX_POLL_INTERVAL_MS (500),
 * OUTBOX_BATCH_SIZE (10), OUTBOX_MAX_ATTEMPTS (5), OUTBOX_RETRY_BASE_MS (1000)
 * and OUTBOX_RETRY_MAX_MS (60000).
 */
export const loadOutboxConfig = (
  env: NodeJS.ProcessEnv = process.env,
): OutboxConfig => {
  const defaults = DEFAULT_OUTBOX_CONFIG;
  return {
    enabled: env.OUTBOX_WORKER_ENABLED !== 'false',
    pollIntervalMs: readInteger(
      env,
      'OUTBOX_POLL_INTERVAL_MS',
      defaults.pollIntervalMs,
      1,
    ),
    batchSize: readInteger(env, 'OUTBOX_BATCH_SIZE', defaults.batchSize, 1),
    maxAttempts: readInteger(
      env,
      'OUTBOX_MAX_ATTEMPTS',
      defaults.maxAttempts,
      1,
    ),
    retryBaseMs: readInteger(
      env,
      'OUTBOX_RETRY_BASE_MS',
      defaults.retryBaseMs,
      0,
    ),
    retryMaxMs: readInteger(
      env,
      'OUTBOX_RETRY_MAX_MS',
      defaults.retryMaxMs,
      0,
    ),
  };
};
