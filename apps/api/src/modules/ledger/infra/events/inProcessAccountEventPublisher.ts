import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { AccountUpdatedEvent } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';

/**
 * In-memory fan-out: each process only notifies SSE connections it owns.
 * Sufficient for a single API replica (the Compose default).
 */
@Injectable()
export class InProcessAccountEventPublisher extends AccountEventPublisher {
  private readonly listeners = new Map<
    string,
    Set<(event: AccountUpdatedEvent) => void>
  >();

  constructor(@Inject(Logger) private readonly logger: Logger) {
    super();
  }

  publish(event: AccountUpdatedEvent): void {
    const subscribers = this.listeners.get(event.accountPublicId);
    this.logger.log({
      msg: 'account event published',
      accountPublicId: event.accountPublicId,
      transactionPublicId: event.transactionPublicId,
      transactionType: event.transactionType,
      subscriberCount: subscribers?.size ?? 0,
    });
    if (!subscribers) {
      return;
    }
    for (const listener of subscribers) {
      listener(event);
    }
  }

  subscribe(
    accountPublicId: string,
    listener: (event: AccountUpdatedEvent) => void,
  ): () => void {
    let subscribers = this.listeners.get(accountPublicId);
    if (!subscribers) {
      subscribers = new Set();
      this.listeners.set(accountPublicId, subscribers);
    }
    subscribers.add(listener);

    return () => {
      const current = this.listeners.get(accountPublicId);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(accountPublicId);
      }
    };
  }
}
