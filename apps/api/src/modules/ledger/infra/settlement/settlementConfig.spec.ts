import {
  DEFAULT_SIMULATED_SETTLEMENT_DELAY_MS,
  loadSettlementConfig,
} from './settlementConfig.js';

describe('loadSettlementConfig', () => {
  it('defaults to 4000 ms when the env is unset', () => {
    expect(loadSettlementConfig({})).toEqual({
      delayMs: DEFAULT_SIMULATED_SETTLEMENT_DELAY_MS,
    });
  });

  it('accepts 0 so tests can settle on the next turn', () => {
    expect(
      loadSettlementConfig({ SIMULATED_SETTLEMENT_DELAY_MS: '0' }),
    ).toEqual({ delayMs: 0 });
  });

  it('rejects a negative or non-integer value', () => {
    expect(() =>
      loadSettlementConfig({ SIMULATED_SETTLEMENT_DELAY_MS: '-1' }),
    ).toThrow(/SIMULATED_SETTLEMENT_DELAY_MS/);
    expect(() =>
      loadSettlementConfig({ SIMULATED_SETTLEMENT_DELAY_MS: '1.5' }),
    ).toThrow(/SIMULATED_SETTLEMENT_DELAY_MS/);
  });
});
