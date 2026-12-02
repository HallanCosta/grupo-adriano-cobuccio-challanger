import { parseSettlementRequestedPayload, retryDelayMs } from './outboxEvent.js';

describe('retryDelayMs', () => {
  const policy = { retryBaseMs: 1_000, retryMaxMs: 10_000 };

  it('doubles the delay on each failed attempt', () => {
    expect(retryDelayMs(1, policy)).toBe(1_000);
    expect(retryDelayMs(2, policy)).toBe(2_000);
    expect(retryDelayMs(3, policy)).toBe(4_000);
  });

  it('caps the delay at retryMaxMs', () => {
    expect(retryDelayMs(10, policy)).toBe(10_000);
  });
});

describe('parseSettlementRequestedPayload', () => {
  it('accepts a payload with the transfer id and destination', () => {
    expect(
      parseSettlementRequestedPayload({
        transactionPublicId: 'txn_1',
        destinationAccountNumber: '99999999-9',
      }),
    ).toEqual({
      transactionPublicId: 'txn_1',
      destinationAccountNumber: '99999999-9',
    });
  });

  it('rejects a payload with missing fields', () => {
    expect(parseSettlementRequestedPayload({ transactionPublicId: 1 })).toBeNull();
  });
});
