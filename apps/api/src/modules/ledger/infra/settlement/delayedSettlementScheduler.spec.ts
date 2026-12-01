import { DelayedSettlementScheduler } from './delayedSettlementScheduler.js';

describe('DelayedSettlementScheduler', () => {
  const logger = { error: vi.fn() } as never;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the work after the delay', async () => {
    const scheduler = new DelayedSettlementScheduler(logger);
    const work = vi.fn().mockResolvedValue(undefined);

    scheduler.schedule('txn_1', work, 2_000);
    expect(work).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2_000);
    expect(work).toHaveBeenCalledOnce();
    scheduler.onModuleDestroy();
  });

  it('does not queue a second job for the same key while one is pending', async () => {
    const scheduler = new DelayedSettlementScheduler(logger);
    const first = vi.fn().mockResolvedValue(undefined);
    const second = vi.fn().mockResolvedValue(undefined);

    scheduler.schedule('txn_1', first, 2_000);
    scheduler.schedule('txn_1', second, 2_000);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });

  it('cancels pending work on destroy', async () => {
    const scheduler = new DelayedSettlementScheduler(logger);
    const work = vi.fn().mockResolvedValue(undefined);

    scheduler.schedule('txn_1', work, 2_000);
    scheduler.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(2_000);

    expect(work).not.toHaveBeenCalled();
  });
});
