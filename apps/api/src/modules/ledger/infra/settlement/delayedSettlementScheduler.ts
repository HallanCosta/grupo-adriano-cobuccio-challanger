import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { SettlementScheduler } from '@/modules/ledger/domain/ports/settlementScheduler.js';

/**
 * In-process delayed scheduler. A second `schedule` with the same key is
 * ignored while the first timer is pending, so a replay does not start
 * another reversal. Timers are cleared when the module is destroyed.
 */
@Injectable()
export class DelayedSettlementScheduler
  extends SettlementScheduler
  implements OnModuleDestroy
{
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(@Inject(Logger) private readonly logger: Logger) {
    super();
  }

  schedule(key: string, work: () => Promise<void>, delayMs: number): void {
    if (this.timers.has(key)) {
      return;
    }
    const timer = setTimeout(() => {
      this.timers.delete(key);
      void work().catch((error: unknown) => {
        this.logger.error({
          err: error,
          key,
          msg: 'deferred settlement failed',
        });
      });
    }, delayMs);
    this.timers.set(key, timer);
  }

  onModuleDestroy(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
