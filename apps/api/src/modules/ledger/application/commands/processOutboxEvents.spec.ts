import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { MetricsService } from '@/metrics/metricsService.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { SettlementFailedError } from '@/modules/ledger/domain/errors/settlementFailedError.js';
import type { OutboxEvent } from '@/modules/ledger/domain/outboxEvent.js';
import {
  type DeadOutboxEventInput,
  type EnqueueOutboxEventInput,
  OutboxRepository,
  type RetryOutboxEventInput,
} from '@/modules/ledger/domain/ports/outboxRepository.js';
import {
  type SettleTransferInput,
  TransferSettlement,
} from '@/modules/ledger/domain/ports/transferSettlement.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { ProcessOutboxEvents } from './processOutboxEvents.js';
import type { ReverseInconsistentTransfer } from './reverseInconsistentTransfer.js';

type Row = OutboxEvent & {
  status: 'PENDING' | 'PROCESSED' | 'DEAD';
  retryInMs?: number;
  lastError?: string;
};

class PassThroughUnitOfWork extends UnitOfWork {
  run<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return work({} as TransactionContext);
  }
}

class InMemoryOutbox extends OutboxRepository {
  rows: Row[] = [];

  add(row: Partial<Row> & Pick<Row, 'type' | 'payload'>): Row {
    const created: Row = {
      id: BigInt(this.rows.length + 1),
      attempts: 0,
      status: 'PENDING',
      ...row,
    };
    this.rows.push(created);
    return created;
  }

  async enqueue(input: EnqueueOutboxEventInput) {
    this.add({ type: input.type, payload: input.payload });
  }

  async claimDue(limit: number) {
    return this.rows
      .filter((row) => row.status === 'PENDING')
      .slice(0, limit)
      .map(({ id, type, payload, attempts }) => ({ id, type, payload, attempts }));
  }

  private find(id: bigint): Row {
    return this.rows.find((row) => row.id === id)!;
  }

  async markProcessed(id: bigint) {
    this.find(id).status = 'PROCESSED';
  }

  async scheduleRetry(id: bigint, input: RetryOutboxEventInput) {
    Object.assign(this.find(id), {
      attempts: input.attempts,
      lastError: input.error,
      retryInMs: input.delayMs,
    });
  }

  async markDead(id: bigint, input: DeadOutboxEventInput) {
    Object.assign(this.find(id), {
      status: 'DEAD',
      attempts: input.attempts,
      lastError: input.error,
    });
  }

  async countPending() {
    return this.rows.filter((row) => row.status === 'PENDING').length;
  }
}

class ScriptedSettlement extends TransferSettlement {
  outcome: 'ok' | 'fail' | 'crash' = 'fail';
  readonly calls: SettleTransferInput[] = [];

  requiresDeferredSettlement(): boolean {
    return true;
  }

  async settle(input: SettleTransferInput): Promise<void> {
    this.calls.push(input);
    if (this.outcome === 'fail') {
      throw new SettlementFailedError();
    }
    if (this.outcome === 'crash') {
      throw new Error('downstream timeout');
    }
  }
}

const reversal = {
  publicId: 'txn_reversal',
  entries: [
    { accountPublicId: 'acc_sender', amount: 2_500n },
    { accountPublicId: 'acc_failure', amount: -2_500n },
  ],
} as unknown as Transaction;

const settlementRequested = {
  type: 'settlement.requested',
  payload: {
    transactionPublicId: 'txn_transfer',
    destinationAccountNumber: '99999999-9',
  },
};

describe('ProcessOutboxEvents', () => {
  let outbox: InMemoryOutbox;
  let settlement: ScriptedSettlement;
  let reverse: { execute: ReturnType<typeof vi.fn> };
  let metrics: {
    recordTransfer: ReturnType<typeof vi.fn>;
    recordReversal: ReturnType<typeof vi.fn>;
    recordOutboxEvent: ReturnType<typeof vi.fn>;
  };
  let logger: { log: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let processOutboxEvents: ProcessOutboxEvents;

  beforeEach(() => {
    outbox = new InMemoryOutbox();
    settlement = new ScriptedSettlement();
    reverse = { execute: vi.fn().mockResolvedValue({ reversal, created: true }) };
    metrics = {
      recordTransfer: vi.fn(),
      recordReversal: vi.fn(),
      recordOutboxEvent: vi.fn(),
    };
    logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    processOutboxEvents = new ProcessOutboxEvents(
      new PassThroughUnitOfWork(),
      outbox,
      settlement,
      reverse as unknown as ReverseInconsistentTransfer,
      { maxAttempts: 3, retryBaseMs: 1_000, retryMaxMs: 10_000 },
      metrics as unknown as MetricsService,
      logger as never,
    );
  });

  it('reverses the transfer when settlement fails and marks the row processed', async () => {
    outbox.add(settlementRequested);

    await expect(processOutboxEvents.execute(10)).resolves.toBe(1);

    expect(settlement.calls).toEqual([settlementRequested.payload]);
    expect(reverse.execute).toHaveBeenCalledWith({
      transactionPublicId: 'txn_transfer',
    });
    expect(outbox.rows[0]?.status).toBe('PROCESSED');
    expect(metrics.recordOutboxEvent).toHaveBeenCalledWith(
      'settlement.requested',
      'reversed',
    );
    expect(metrics.recordTransfer).toHaveBeenCalledWith('reversed');
    expect(metrics.recordReversal).toHaveBeenCalledWith('success', 'TRANSFER', 2_500);
  });

  it('does not count the reversal again when it already existed', async () => {
    reverse.execute.mockResolvedValue({ reversal, created: false });
    outbox.add(settlementRequested);

    await processOutboxEvents.execute(10);

    expect(outbox.rows[0]?.status).toBe('PROCESSED');
    expect(metrics.recordReversal).not.toHaveBeenCalled();
    expect(metrics.recordOutboxEvent).toHaveBeenCalledWith(
      'settlement.requested',
      'reversed',
    );
  });

  it('marks the row processed without reversing when settlement succeeds', async () => {
    settlement.outcome = 'ok';
    outbox.add(settlementRequested);

    await processOutboxEvents.execute(10);

    expect(reverse.execute).not.toHaveBeenCalled();
    expect(outbox.rows[0]?.status).toBe('PROCESSED');
    expect(metrics.recordOutboxEvent).toHaveBeenCalledWith(
      'settlement.requested',
      'settled',
    );
  });

  it('skips a transfer the user already refunded', async () => {
    reverse.execute.mockRejectedValue(new AlreadyRefundedError());
    outbox.add(settlementRequested);

    await processOutboxEvents.execute(10);

    expect(outbox.rows[0]?.status).toBe('PROCESSED');
    expect(metrics.recordOutboxEvent).toHaveBeenCalledWith(
      'settlement.requested',
      'skipped',
    );
  });

  it('retries a transient error with exponential backoff', async () => {
    settlement.outcome = 'crash';
    outbox.add(settlementRequested);

    await processOutboxEvents.execute(10);
    expect(outbox.rows[0]).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      retryInMs: 1_000,
      lastError: 'downstream timeout',
    });

    await processOutboxEvents.execute(10);
    expect(outbox.rows[0]).toMatchObject({
      status: 'PENDING',
      attempts: 2,
      retryInMs: 2_000,
    });
    expect(metrics.recordOutboxEvent).toHaveBeenLastCalledWith(
      'settlement.requested',
      'retried',
    );
  });

  it('marks the row dead after max attempts and logs it', async () => {
    settlement.outcome = 'crash';
    outbox.add({ ...settlementRequested, attempts: 2 });

    await processOutboxEvents.execute(10);

    expect(outbox.rows[0]).toMatchObject({ status: 'DEAD', attempts: 3 });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: 'outbox event is dead', attempts: 3 }),
    );
    expect(metrics.recordOutboxEvent).toHaveBeenCalledWith(
      'settlement.requested',
      'dead',
    );
  });

  it('marks an unknown type or a malformed payload dead without retrying', async () => {
    outbox.add({ type: 'something.else', payload: {} });
    outbox.add({ type: 'settlement.requested', payload: { transactionPublicId: 1 } });

    await processOutboxEvents.execute(10);

    expect(outbox.rows.map((row) => [row.status, row.attempts])).toEqual([
      ['DEAD', 1],
      ['DEAD', 1],
    ]);
    expect(settlement.calls).toEqual([]);
  });

  it('claims at most batchSize rows per run', async () => {
    outbox.add(settlementRequested);
    outbox.add(settlementRequested);
    outbox.add(settlementRequested);

    await expect(processOutboxEvents.execute(2)).resolves.toBe(2);
    expect(outbox.rows.map((row) => row.status)).toEqual([
      'PROCESSED',
      'PROCESSED',
      'PENDING',
    ]);
  });
});
