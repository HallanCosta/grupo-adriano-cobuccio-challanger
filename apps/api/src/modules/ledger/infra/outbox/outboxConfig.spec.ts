import { DEFAULT_OUTBOX_CONFIG, loadOutboxConfig } from './outboxConfig.js';

describe('loadOutboxConfig', () => {
  it('uses the defaults when the env is unset', () => {
    expect(loadOutboxConfig({})).toEqual(DEFAULT_OUTBOX_CONFIG);
    expect(DEFAULT_OUTBOX_CONFIG.pollIntervalMs).toBe(500);
  });

  it('reads the poll interval, attempts and backoff from the env', () => {
    expect(
      loadOutboxConfig({
        OUTBOX_WORKER_ENABLED: 'false',
        OUTBOX_POLL_INTERVAL_MS: '50',
        OUTBOX_BATCH_SIZE: '3',
        OUTBOX_MAX_ATTEMPTS: '2',
        OUTBOX_RETRY_BASE_MS: '0',
        OUTBOX_RETRY_MAX_MS: '100',
      }),
    ).toEqual({
      enabled: false,
      pollIntervalMs: 50,
      batchSize: 3,
      maxAttempts: 2,
      retryBaseMs: 0,
      retryMaxMs: 100,
    });
  });

  it('rejects invalid numbers', () => {
    expect(() => loadOutboxConfig({ OUTBOX_POLL_INTERVAL_MS: '0' })).toThrow(
      /OUTBOX_POLL_INTERVAL_MS/,
    );
    expect(() => loadOutboxConfig({ OUTBOX_MAX_ATTEMPTS: '1.5' })).toThrow(
      /OUTBOX_MAX_ATTEMPTS/,
    );
  });
});
