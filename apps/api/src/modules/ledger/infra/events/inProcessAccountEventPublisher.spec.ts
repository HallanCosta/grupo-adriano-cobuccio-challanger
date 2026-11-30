import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import {
  ACCOUNT_UPDATED_EVENT,
  type AccountUpdatedEvent,
} from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { InProcessAccountEventPublisher } from './inProcessAccountEventPublisher.js';

const silentLogger = { log: vi.fn<() => void>() } as unknown as Logger;

const eventFor = (
  accountPublicId: string,
  transactionPublicId: string,
): AccountUpdatedEvent => ({
  type: ACCOUNT_UPDATED_EVENT,
  accountPublicId,
  transactionPublicId,
  transactionType: 'TRANSFER',
  amount: 1_000,
  counterpartyName: 'Hállan Costa',
});

describe('InProcessAccountEventPublisher', () => {
  it('delivers an event only to subscribers of the target account', () => {
    const publisher = new InProcessAccountEventPublisher(silentLogger);
    const receivedByOwner: AccountUpdatedEvent[] = [];
    const receivedByStranger: AccountUpdatedEvent[] = [];

    publisher.subscribe('acc_owner', (event) => {
      receivedByOwner.push(event);
    });
    publisher.subscribe('acc_stranger', (event) => {
      receivedByStranger.push(event);
    });

    const event = eventFor('acc_owner', 'txn_1');
    publisher.publish(event);

    expect(receivedByOwner).toEqual([event]);
    expect(receivedByStranger).toEqual([]);
  });

  it('notifies every subscriber of the same account', () => {
    const publisher = new InProcessAccountEventPublisher(silentLogger);
    const first: AccountUpdatedEvent[] = [];
    const second: AccountUpdatedEvent[] = [];

    publisher.subscribe('acc_owner', (event) => {
      first.push(event);
    });
    publisher.subscribe('acc_owner', (event) => {
      second.push(event);
    });

    const event = eventFor('acc_owner', 'txn_2');
    publisher.publish(event);

    expect(first).toEqual([event]);
    expect(second).toEqual([event]);
  });

  it('stops notifying a listener after it unsubscribes', () => {
    const publisher = new InProcessAccountEventPublisher(silentLogger);
    const received: AccountUpdatedEvent[] = [];
    const unsubscribe = publisher.subscribe('acc_owner', (event) => {
      received.push(event);
    });

    publisher.publish(eventFor('acc_owner', 'txn_3'));
    unsubscribe();
    publisher.publish(eventFor('acc_owner', 'txn_4'));

    expect(received.map((event) => event.transactionPublicId)).toEqual([
      'txn_3',
    ]);
  });

  it('does not throw when publishing to an account with no subscribers', () => {
    const publisher = new InProcessAccountEventPublisher(silentLogger);

    expect(() =>
      publisher.publish(eventFor('acc_nobody', 'txn_5')),
    ).not.toThrow();
  });
});
