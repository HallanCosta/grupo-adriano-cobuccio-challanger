import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { MetricsService } from '@/metrics/metricsService.js';
import { ProcessOutboxEvents } from '@/modules/ledger/application/commands/processOutboxEvents.js';
import { OutboxRepository } from '@/modules/ledger/domain/ports/outboxRepository.js';
import { OUTBOX_CONFIG, type OutboxConfig } from './outboxConfig.js';

/**
 * Polls the outbox while the app runs. It starts on bootstrap, waits
 * `pollIntervalMs` between polls (or polls again at once after a full
 * batch) and, on shutdown, stops polling and waits for the batch in flight.
 * A batch interrupted by a crash rolls back and is processed after restart.
 */
@Injectable()
export class OutboxWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;

  constructor(
    @Inject(ProcessOutboxEvents)
    private readonly processOutboxEvents: ProcessOutboxEvents,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(OUTBOX_CONFIG) private readonly config: OutboxConfig,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.enabled) {
      this.logger.log({ msg: 'outbox worker disabled' });
      return;
    }
    this.running = true;
    this.logger.log({
      msg: 'outbox worker started',
      pollIntervalMs: this.config.pollIntervalMs,
    });
    this.scheduleNext(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.inFlight;
  }

  /** Runs one poll now; used by tests to drain without waiting. */
  async pollOnce(): Promise<number> {
    const claimed = await this.processOutboxEvents.execute(
      this.config.batchSize,
    );
    this.metrics.setOutboxPending(await this.outbox.countPending());
    return claimed;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) {
      return;
    }
    this.timer = setTimeout(() => {
      this.inFlight = this.tick().finally(() => {
        this.inFlight = undefined;
      });
    }, delayMs);
  }

  private async tick(): Promise<void> {
    let claimed = 0;
    try {
      claimed = await this.pollOnce();
    } catch (error) {
      this.logger.error({ msg: 'outbox poll failed', err: error });
    }
    this.scheduleNext(
      claimed >= this.config.batchSize ? 0 : this.config.pollIntervalMs,
    );
  }
}
