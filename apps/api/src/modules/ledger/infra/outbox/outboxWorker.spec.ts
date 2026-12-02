import type { MetricsService } from '@/metrics/metricsService.js';
import type { ProcessOutboxEvents } from '@/modules/ledger/application/commands/processOutboxEvents.js';
import type { OutboxRepository } from '@/modules/ledger/domain/ports/outboxRepository.js';
import { DEFAULT_OUTBOX_CONFIG, type OutboxConfig } from './outboxConfig.js';
import { OutboxWorker } from './outboxWorker.js';

describe('OutboxWorker', () => {
  const build = (config: Partial<OutboxConfig>, execute = vi.fn().mockResolvedValue(0)) => {
    const metrics = { setOutboxPending: vi.fn() };
    const worker = new OutboxWorker(
      { execute } as unknown as ProcessOutboxEvents,
      { countPending: vi.fn().mockResolvedValue(3) } as unknown as OutboxRepository,
      { ...DEFAULT_OUTBOX_CONFIG, ...config },
      metrics as unknown as MetricsService,
      { log: vi.fn(), error: vi.fn() } as never,
    );
    return { worker, execute, metrics };
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('polls on bootstrap and then every pollIntervalMs', async () => {
    const { worker, execute, metrics } = build({ pollIntervalMs: 500, batchSize: 10 });

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(10);
    expect(metrics.setOutboxPending).toHaveBeenCalledWith(3);

    await vi.advanceTimersByTimeAsync(499);
    expect(execute).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(execute).toHaveBeenCalledTimes(2);

    await worker.onModuleDestroy();
  });

  it('polls again at once after a full batch', async () => {
    const execute = vi.fn().mockResolvedValueOnce(2).mockResolvedValue(0);
    const { worker } = build({ pollIntervalMs: 500, batchSize: 2 }, execute);

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10);
    expect(execute).toHaveBeenCalledTimes(2);

    await worker.onModuleDestroy();
  });

  it('keeps polling after a failed poll', async () => {
    const execute = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(0);
    const { worker } = build({ pollIntervalMs: 100 }, execute);

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(100);
    expect(execute).toHaveBeenCalledTimes(2);

    await worker.onModuleDestroy();
  });

  it('does not start when disabled', async () => {
    const { worker, execute } = build({ enabled: false });

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(execute).not.toHaveBeenCalled();
  });

  it('stops polling and waits for the batch in flight on shutdown', async () => {
    let finish: (value: number) => void = () => undefined;
    const execute = vi.fn().mockImplementation(
      () => new Promise<number>((resolve) => { finish = resolve; }),
    );
    const { worker } = build({ pollIntervalMs: 100 }, execute);

    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    let stopped = false;
    const stopping = worker.onModuleDestroy().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    finish(0);
    await stopping;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
