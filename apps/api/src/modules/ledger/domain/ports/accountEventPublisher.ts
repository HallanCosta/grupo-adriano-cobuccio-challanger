import type { AccountUpdatedEvent } from '@/modules/ledger/domain/accountUpdatedEvent.js';

/**
 * Fan-out port for account updates after a ledger transaction commits.
 * The in-process implementation only reaches subscribers on the same
 * Node process; see the API README for a Postgres LISTEN/NOTIFY path
 * when running more than one API replica.
 */
export abstract class AccountEventPublisher {
  abstract publish(event: AccountUpdatedEvent): void;

  /** Registers a listener for one account and returns an unsubscribe function. */
  abstract subscribe(
    accountPublicId: string,
    listener: (event: AccountUpdatedEvent) => void,
  ): () => void;
}
