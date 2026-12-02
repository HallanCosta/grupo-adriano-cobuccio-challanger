import { randomUUIDv7, randomUUID } from 'node:crypto';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import { InsufficientFundsError } from '@/modules/ledger/domain/errors/insufficientFundsError.js';
import { SelfTransferError } from '@/modules/ledger/domain/errors/selfTransferError.js';
import { hashTransferRequest } from '@/modules/ledger/domain/idempotency.js';
import {
  ACCOUNT_UPDATED_EVENT,
  type AccountUpdatedEvent,
} from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';
import {
  LedgerRepository,
  type AccountMovement,
  type AccountMovementCursor,
  type AccountMovementPage,
  type PostTransactionInput,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';
import type { LedgerEntry } from '@/modules/ledger/domain/ledgerEntry.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { MetricsService } from '@/metrics/metricsService.js';
import {
  type DeadOutboxEventInput,
  type EnqueueOutboxEventInput,
  OutboxRepository,
  type RetryOutboxEventInput,
} from '@/modules/ledger/domain/ports/outboxRepository.js';
import type { OutboxEvent } from '@/modules/ledger/domain/outboxEvent.js';
import { SimulatedTransferSettlement } from '@/modules/ledger/infra/settlement/simulatedTransferSettlement.js';
import {
  SIMULATED_FAILURE_ACCOUNT_NUMBER,
  SIMULATED_FAILURE_DISPLAY_NAME,
} from '@/modules/ledger/domain/simulatedFailureAccount.js';
import { ProcessOutboxEvents } from './processOutboxEvents.js';
import { ReverseInconsistentTransfer } from './reverseInconsistentTransfer.js';
import { TransferFunds } from './transferFunds.js';

type FakeTx = TransactionContext & { db: FakeDatabase };

type IdempotencyRecord = {
  id: bigint;
  userId: string;
  key: string;
  requestHash: string;
  transactionPublicId: string | null;
};

class FakeDatabase {
  accounts: Account[] = [];
  balances = new Map<string, bigint>();
  names = new Map<string, string>();
  transactions: Transaction[] = [];
  keys: IdempotencyRecord[] = [];
  nextKeyId = 1n;
  outbox: FakeOutboxRow[] = [];
  nextOutboxId = 1n;
}

type FakeOutboxRow = OutboxEvent & {
  status: 'PENDING' | 'PROCESSED' | 'DEAD';
  delayMs: number;
  lastError?: string;
};

class FakeUnitOfWork extends UnitOfWork {
  constructor(private readonly db: FakeDatabase) {
    super();
  }

  async run<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const snapshot: FakeDatabase = {
      accounts: [...this.db.accounts],
      balances: new Map(this.db.balances),
      names: new Map(this.db.names),
      transactions: this.db.transactions.map((transaction) => ({
        ...transaction,
        entries: [...transaction.entries],
      })),
      keys: this.db.keys.map((record) => ({ ...record })),
      nextKeyId: this.db.nextKeyId,
      outbox: this.db.outbox.map((row) => ({ ...row })),
      nextOutboxId: this.db.nextOutboxId,
    };
    const tx = { db: snapshot } as unknown as FakeTx;
    const result = await work(tx);
    this.db.accounts = snapshot.accounts;
    this.db.balances = snapshot.balances;
    this.db.names = snapshot.names;
    this.db.transactions = snapshot.transactions;
    this.db.keys = snapshot.keys;
    this.db.nextKeyId = snapshot.nextKeyId;
    this.db.outbox = snapshot.outbox;
    this.db.nextOutboxId = snapshot.nextOutboxId;
    return result;
  }
}

/**
 * The worker's UnitOfWork only holds outbox row locks; the reversal commits in
 * its own UnitOfWork. Running it against the live fake database keeps the
 * snapshot of one from overwriting the commit of the other.
 */
class FakeOutboxUnitOfWork extends UnitOfWork {
  constructor(private readonly db: FakeDatabase) {
    super();
  }

  run<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    return work({ db: this.db } as unknown as FakeTx);
  }
}

class FakeAccountRepository extends AccountRepository {
  constructor(private readonly initial: FakeDatabase) {
    super();
  }

  private store(tx?: TransactionContext): FakeDatabase {
    return tx ? (tx as FakeTx).db : this.initial;
  }

  async openUserAccount(): Promise<Account> {
    throw new Error('not implemented');
  }
  async openSystemAccount(): Promise<Account> {
    throw new Error('not implemented');
  }
  async findByPublicId(publicId: string, tx?: TransactionContext) {
    return (
      this.store(tx).accounts.find((account) => account.publicId === publicId) ??
      null
    );
  }
  async findByType(type: AccountType, tx?: TransactionContext) {
    return (
      this.store(tx).accounts.find((account) => account.type === type) ?? null
    );
  }
  async findByUserId(userId: string, tx?: TransactionContext) {
    return (
      this.store(tx).accounts.find((account) => account.userId === userId) ??
      null
    );
  }
  async findByAccountNumber(accountNumber: string, tx?: TransactionContext) {
    return (
      this.store(tx).accounts.find(
        (account) => account.accountNumber === accountNumber,
      ) ?? null
    );
  }
  async getBalance(accountPublicId: string, tx?: TransactionContext) {
    return this.store(tx).balances.get(accountPublicId) ?? 0n;
  }
  async lockByPublicIds(publicIds: string[], tx: TransactionContext) {
    return publicIds.map((publicId) => {
      const account = this.store(tx).accounts.find(
        (item) => item.publicId === publicId,
      );
      if (!account) {
        throw new AccountNotFoundError();
      }
      return account;
    });
  }
}

class FakeLedgerRepository extends LedgerRepository {
  constructor(private readonly initial: FakeDatabase) {
    super();
  }

  private store(tx?: TransactionContext): FakeDatabase {
    return tx ? (tx as FakeTx).db : this.initial;
  }

  async post(input: PostTransactionInput, tx: TransactionContext) {
    const db = this.store(tx);
    const now = new Date();
    const publicId = `txn_${randomUUIDv7()}`;
    const entries: LedgerEntry[] = input.postings.map((posting) => {
      const previous = db.balances.get(posting.accountPublicId) ?? 0n;
      const balanceAfter = previous + posting.amount;
      db.balances.set(posting.accountPublicId, balanceAfter);
      return {
        publicId: `le_${randomUUIDv7()}`,
        transactionPublicId: publicId,
        accountPublicId: posting.accountPublicId,
        amount: posting.amount,
        balanceAfter,
        createdAt: now,
      };
    });
    const transaction: Transaction = {
      publicId,
      type: input.type,
      metadata: input.metadata ?? null,
      reversalOf: input.reversalOf ?? null,
      entries,
      createdAt: now,
    };
    db.transactions.push(transaction);
    return transaction;
  }

  async findByPublicId(publicId: string, tx?: TransactionContext) {
    return (
      this.store(tx).transactions.find((item) => item.publicId === publicId) ??
      null
    );
  }

  async findCompensationOf(originalPublicId: string, tx?: TransactionContext) {
    return (
      this.store(tx).transactions.find(
        (item) => item.reversalOf === originalPublicId,
      ) ?? null
    );
  }

  async findRecentForAccount(
    accountPublicId: string,
    limit: number,
    tx?: TransactionContext,
  ): Promise<AccountMovement[]> {
    const movements: AccountMovement[] = [];
    for (const transaction of [...this.store(tx).transactions].reverse()) {
      const entry = transaction.entries.find(
        (item) => item.accountPublicId === accountPublicId,
      );
      if (!entry) {
        continue;
      }
      movements.push({
        transactionPublicId: transaction.publicId,
        type: transaction.type,
        metadata: transaction.metadata,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        createdAt: transaction.createdAt,
        reversalOf: transaction.reversalOf,
        refunded: this.store(tx).transactions.some(
          (item) =>
            item.reversalOf === transaction.publicId &&
            item.type === 'REFUND',
        ),
        reversed: this.store(tx).transactions.some(
          (item) =>
            item.reversalOf === transaction.publicId &&
            item.type === 'REVERSAL',
        ),
      });
      if (movements.length === limit) {
        break;
      }
    }
    return movements;
  }

  async findPageForAccount(
    accountPublicId: string,
    options: { limit: number; cursor?: AccountMovementCursor },
    tx?: TransactionContext,
  ): Promise<AccountMovementPage> {
    const movements = await this.findRecentForAccount(
      accountPublicId,
      options.limit,
      tx,
    );
    return { movements, nextCursor: null };
  }
}

class FakeIdempotencyKeyRepository extends IdempotencyKeyRepository {
  constructor(private readonly initial: FakeDatabase) {
    super();
  }

  private store(tx?: TransactionContext): FakeDatabase {
    return tx ? (tx as FakeTx).db : this.initial;
  }

  async reserve(
    input: { userId: string; key: string; requestHash: string },
    tx: TransactionContext,
  ) {
    const db = this.store(tx);
    const existing = db.keys.find(
      (record) => record.userId === input.userId && record.key === input.key,
    );
    if (!existing) {
      const record: IdempotencyRecord = {
        id: db.nextKeyId,
        userId: input.userId,
        key: input.key,
        requestHash: input.requestHash,
        transactionPublicId: null,
      };
      db.nextKeyId += 1n;
      db.keys.push(record);
      return { outcome: 'acquired' as const, id: record.id };
    }
    if (existing.requestHash !== input.requestHash) {
      throw new IdempotencyKeyConflictError();
    }
    if (!existing.transactionPublicId) {
      throw new Error('Idempotency key was reserved without a transaction');
    }
    return {
      outcome: 'replay' as const,
      transactionPublicId: existing.transactionPublicId,
    };
  }

  async attachTransaction(
    id: bigint,
    transactionPublicId: string,
    tx: TransactionContext,
  ) {
    const record = this.store(tx).keys.find((item) => item.id === id);
    if (!record) {
      throw new Error('Idempotency key not found');
    }
    record.transactionPublicId = transactionPublicId;
  }
}

class FakeUserNameDirectory extends UserNameDirectory {
  constructor(private readonly initial: FakeDatabase) {
    super();
  }

  private store(tx?: TransactionContext): FakeDatabase {
    return tx ? (tx as FakeTx).db : this.initial;
  }

  async findNameByUserId(userId: string, tx?: TransactionContext) {
    return this.store(tx).names.get(userId) ?? null;
  }
}


class FakeOutboxRepository extends OutboxRepository {
  constructor(private readonly initial: FakeDatabase) {
    super();
  }

  private store(tx?: TransactionContext): FakeDatabase {
    return tx ? (tx as FakeTx).db : this.initial;
  }

  private row(id: bigint, tx: TransactionContext): FakeOutboxRow {
    const found = this.store(tx).outbox.find((item) => item.id === id);
    if (!found) {
      throw new Error('outbox row not found');
    }
    return found;
  }

  async enqueue(input: EnqueueOutboxEventInput, tx: TransactionContext) {
    const db = this.store(tx);
    db.outbox.push({
      id: db.nextOutboxId++,
      type: input.type,
      payload: input.payload,
      attempts: 0,
      status: 'PENDING',
      delayMs: input.delayMs,
    });
  }

  // The fake ignores available_at: every PENDING row is due.
  async claimDue(limit: number, tx: TransactionContext) {
    return this.store(tx)
      .outbox.filter((item) => item.status === 'PENDING')
      .slice(0, limit)
      .map(({ id, type, payload, attempts }) => ({ id, type, payload, attempts }));
  }

  async markProcessed(id: bigint, tx: TransactionContext) {
    this.row(id, tx).status = 'PROCESSED';
  }

  async scheduleRetry(id: bigint, input: RetryOutboxEventInput, tx: TransactionContext) {
    Object.assign(this.row(id, tx), {
      attempts: input.attempts,
      lastError: input.error,
      delayMs: input.delayMs,
    });
  }

  async markDead(id: bigint, input: DeadOutboxEventInput, tx: TransactionContext) {
    Object.assign(this.row(id, tx), {
      status: 'DEAD',
      attempts: input.attempts,
      lastError: input.error,
    });
  }

  async countPending() {
    return this.initial.outbox.filter((item) => item.status === 'PENDING').length;
  }
}

class FakeAccountEventPublisher extends AccountEventPublisher {
  readonly events: AccountUpdatedEvent[] = [];

  publish(event: AccountUpdatedEvent): void {
    this.events.push(event);
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

describe('TransferFunds', () => {
  const senderId = randomUUID();
  const recipientId = randomUUID();
  let db: FakeDatabase;
  let source: Account;
  let destination: Account;
  let failureAccount: Account;
  let accountEvents: FakeAccountEventPublisher;
  let processOutboxEvents: ProcessOutboxEvents;
  let reverseInconsistentTransfer: ReverseInconsistentTransfer;
  let transferFunds: TransferFunds;

  const input = {
    userId: senderId,
    destinationAccountNumber: '10000001-7',
    amount: 2_500n,
    idempotencyKey: 'trf-1',
  };

  beforeEach(() => {
    db = new FakeDatabase();
    source = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: senderId,
      type: AccountType.USER,
      accountNumber: '10000000-8',
      createdAt: new Date(),
    };
    destination = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: recipientId,
      type: AccountType.USER,
      accountNumber: '10000001-7',
      createdAt: new Date(),
    };
    failureAccount = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: null,
      type: AccountType.FAILURE_SIMULATION,
      accountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
      createdAt: new Date(),
    };
    db.accounts.push(source, destination, failureAccount);
    db.balances.set(source.publicId, 10_000n);
    db.balances.set(destination.publicId, 1_000n);
    db.names.set(senderId, 'Hállan Costa');
    db.names.set(recipientId, 'Maria Silva');
    accountEvents = new FakeAccountEventPublisher();
    reverseInconsistentTransfer = new ReverseInconsistentTransfer(
      new FakeUnitOfWork(db),
      new FakeAccountRepository(db),
      new FakeLedgerRepository(db),
      accountEvents,
    );
    transferFunds = new TransferFunds(
      new FakeUnitOfWork(db),
      new FakeAccountRepository(db),
      new FakeLedgerRepository(db),
      new FakeIdempotencyKeyRepository(db),
      new FakeUserNameDirectory(db),
      accountEvents,
      new SimulatedTransferSettlement(),
      new FakeOutboxRepository(db),
      { delayMs: 2_000 },
    );
    processOutboxEvents = new ProcessOutboxEvents(
      new FakeOutboxUnitOfWork(db),
      new FakeOutboxRepository(db),
      new SimulatedTransferSettlement(),
      reverseInconsistentTransfer,
      { maxAttempts: 3, retryBaseMs: 1_000, retryMaxMs: 10_000 },
      {
        recordTransfer: vi.fn(),
        recordReversal: vi.fn(),
        recordOutboxEvent: vi.fn(),
      } as unknown as MetricsService,
      { log: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
    );
  });

  const drainOutbox = () => processOutboxEvents.execute(10);

  it('posts a balanced transfer and moves the amount between user accounts', async () => {
    const result = await transferFunds.execute(input);

    expect(result.replayed).toBe(false);
    expect(result.status).toBe('COMPLETED');
    // User-to-user transfers settle inline; nothing goes to the outbox.
    expect(db.outbox).toEqual([]);
    expect(result.reversal).toBeUndefined();
    expect(result.amount).toBe(2_500n);
    expect(result.destinationAccountNumber).toBe('10000001-7');
    expect(result.destinationDisplayName).toBe('Maria Silva');
    expect(result.sourceAccountPublicId).toBe(source.publicId);
    expect(result.sourceBalanceAfter).toBe(7_500n);
    expect(result.transaction.type).toBe('TRANSFER');
    expect(result.transaction.metadata).toEqual({
      sourceAccountNumber: '10000000-8',
      destinationAccountNumber: '10000001-7',
      sourceDisplayName: 'Hállan Costa',
      destinationDisplayName: 'Maria Silva',
    });
    expect(result.transaction.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountPublicId: source.publicId,
          amount: -2_500n,
          balanceAfter: 7_500n,
        }),
        expect.objectContaining({
          accountPublicId: destination.publicId,
          amount: 2_500n,
          balanceAfter: 3_500n,
        }),
      ]),
    );
    expect(db.balances.get(source.publicId)).toBe(7_500n);
    expect(db.balances.get(destination.publicId)).toBe(3_500n);
    expect(db.transactions).toHaveLength(1);
  });

  it('rejects a transfer to the same account', async () => {
    await expect(
      transferFunds.execute({
        ...input,
        destinationAccountNumber: source.accountNumber,
      }),
    ).rejects.toBeInstanceOf(SelfTransferError);
    expect(db.transactions).toHaveLength(0);
    expect(db.balances.get(source.publicId)).toBe(10_000n);
    expect(db.keys).toHaveLength(0);
  });

  it('rejects an unknown destination account', async () => {
    await expect(
      transferFunds.execute({
        ...input,
        destinationAccountNumber: '10000002-6',
      }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
    expect(db.transactions).toHaveLength(0);
    expect(db.keys).toHaveLength(0);
  });

  it('rejects a transfer to a system account as not found', async () => {
    db.accounts.push({
      publicId: `acc_${randomUUIDv7()}`,
      userId: null,
      type: AccountType.EXTERNAL_CASH,
      accountNumber: '10000003-5',
      createdAt: new Date(),
    });

    await expect(
      transferFunds.execute({
        ...input,
        destinationAccountNumber: '10000003-5',
      }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
    expect(db.transactions).toHaveLength(0);
  });

  it('refuses a transfer that would take the source below zero', async () => {
    await expect(
      transferFunds.execute({ ...input, amount: 10_001n }),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
    expect(db.transactions).toHaveLength(0);
    expect(db.balances.get(source.publicId)).toBe(10_000n);
    expect(db.balances.get(destination.publicId)).toBe(1_000n);
    expect(db.keys).toHaveLength(0);
  });

  it('returns the original transaction on an idempotent retry', async () => {
    const first = await transferFunds.execute(input);
    const second = await transferFunds.execute(input);

    expect(second.replayed).toBe(true);
    expect(second.transaction.publicId).toBe(first.transaction.publicId);
    expect(second.sourceBalanceAfter).toBe(first.sourceBalanceAfter);
    expect(db.transactions).toHaveLength(1);
    expect(db.balances.get(source.publicId)).toBe(7_500n);
    expect(hashTransferRequest(input.destinationAccountNumber, input.amount)).toHaveLength(
      64,
    );
  });

  it('rejects the same idempotency key with a different payload', async () => {
    await transferFunds.execute(input);

    await expect(
      transferFunds.execute({ ...input, amount: 1_000n }),
    ).rejects.toBeInstanceOf(IdempotencyKeyConflictError);
    expect(db.transactions).toHaveLength(1);
    expect(db.balances.get(source.publicId)).toBe(7_500n);
  });

  it('publishes account.updated to both sides after a transfer commits', async () => {
    const result = await transferFunds.execute(input);
    const destination = db.accounts.find(
      (item) => item.accountNumber === '10000001-7',
    );

    expect(destination).toBeDefined();
    expect(accountEvents.events).toEqual([
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: source.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'TRANSFER',
        amount: -2_500,
        counterpartyName: 'Maria Silva',
      },
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: destination!.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'TRANSFER',
        amount: 2_500,
        counterpartyName: 'Hállan Costa',
      },
    ]);
  });

  it('does not publish account.updated when the transfer is replayed', async () => {
    await transferFunds.execute(input);
    accountEvents.events.length = 0;

    const second = await transferFunds.execute(input);

    expect(second.replayed).toBe(true);
    expect(accountEvents.events).toEqual([]);
  });

  describe('to the simulated failure account (99999999-9)', () => {
    const failingInput = {
      ...input,
      destinationAccountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
      idempotencyKey: 'trf-fail-1',
    };

    it('debits the sender immediately and returns PENDING_SETTLEMENT', async () => {
      const result = await transferFunds.execute(failingInput);

      expect(result.status).toBe('PENDING_SETTLEMENT');
      expect(result.reversal).toBeUndefined();
      expect(result.destinationDisplayName).toBe(SIMULATED_FAILURE_DISPLAY_NAME);
      expect(result.sourceBalanceAfter).toBe(7_500n);
      expect(db.transactions).toHaveLength(1);
      expect(db.transactions[0]?.type).toBe('TRANSFER');
      expect(db.balances.get(source.publicId)).toBe(7_500n);
      expect(db.outbox).toEqual([
        expect.objectContaining({
          type: 'settlement.requested',
          status: 'PENDING',
          delayMs: 2_000,
          payload: {
            transactionPublicId: result.transaction.publicId,
            destinationAccountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
          },
        }),
      ]);
    });

    it('reverses the transfer after settlement runs', async () => {
      const result = await transferFunds.execute(failingInput);
      await drainOutbox();

      const [transfer, reversal] = db.transactions;
      expect(db.transactions).toHaveLength(2);
      expect(transfer?.publicId).toBe(result.transaction.publicId);
      expect(reversal?.type).toBe('REVERSAL');
      expect(reversal?.reversalOf).toBe(transfer?.publicId);
      expect(reversal?.metadata).toMatchObject({
        originalType: 'TRANSFER',
        reason: 'inconsistency',
        initiatedBy: 'system',
        destinationAccountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
        destinationDisplayName: SIMULATED_FAILURE_DISPLAY_NAME,
      });
      expect(reversal?.entries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountPublicId: source.publicId,
            amount: 2_500n,
            balanceAfter: 10_000n,
          }),
          expect.objectContaining({
            accountPublicId: failureAccount.publicId,
            amount: -2_500n,
            balanceAfter: 0n,
          }),
        ]),
      );
      expect(db.balances.get(source.publicId)).toBe(10_000n);
      expect(db.balances.get(failureAccount.publicId)).toBe(0n);
    });

    it('publishes the system reversal to the sender', async () => {
      const result = await transferFunds.execute(failingInput);
      await drainOutbox();
      const reversal = db.transactions.find((item) => item.type === 'REVERSAL');

      expect(accountEvents.events).toContainEqual({
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: source.publicId,
        transactionPublicId: reversal!.publicId,
        transactionType: 'REVERSAL',
        originalType: 'TRANSFER',
        amount: 2_500,
        counterpartyName: SIMULATED_FAILURE_DISPLAY_NAME,
      });
      expect(result.status).toBe('PENDING_SETTLEMENT');
    });

    it('marks the outbox row processed after the reversal', async () => {
      await transferFunds.execute(failingInput);
      await drainOutbox();

      expect(db.outbox.map((row) => row.status)).toEqual(['PROCESSED']);
    });

    it('does not enqueue a second settlement when the same key is replayed while pending', async () => {
      const first = await transferFunds.execute(failingInput);
      const second = await transferFunds.execute(failingInput);

      expect(second.replayed).toBe(true);
      expect(second.status).toBe('PENDING_SETTLEMENT');
      expect(second.transaction.publicId).toBe(first.transaction.publicId);
      expect(db.outbox).toHaveLength(1);
      await drainOutbox();
      expect(db.transactions).toHaveLength(2);
      expect(db.balances.get(source.publicId)).toBe(10_000n);
    });

    it('returns the same reversal on a replay after settlement without posting again', async () => {
      const first = await transferFunds.execute(failingInput);
      await drainOutbox();
      const second = await transferFunds.execute(failingInput);
      const reversal = db.transactions.find((item) => item.type === 'REVERSAL');

      expect(second.replayed).toBe(true);
      expect(second.status).toBe('REVERSED');
      expect(second.reversal?.transaction.publicId).toBe(reversal?.publicId);
      expect(second.reversal?.transaction.publicId).not.toBe(
        first.transaction.publicId,
      );
      expect(db.transactions).toHaveLength(2);
      expect(db.balances.get(source.publicId)).toBe(10_000n);
    });

    it('reverses on the next worker run without a replay (restart recovery)', async () => {
      const first = await transferFunds.execute(failingInput);
      // A fresh worker (new process) only needs the committed outbox row.
      const recovered = new ProcessOutboxEvents(
        new FakeOutboxUnitOfWork(db),
        new FakeOutboxRepository(db),
        new SimulatedTransferSettlement(),
        reverseInconsistentTransfer,
        { maxAttempts: 3, retryBaseMs: 1_000, retryMaxMs: 10_000 },
        {
          recordTransfer: vi.fn(),
          recordReversal: vi.fn(),
          recordOutboxEvent: vi.fn(),
        } as unknown as MetricsService,
        { log: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      );

      await recovered.execute(10);
      expect(db.transactions).toHaveLength(2);
      expect(db.transactions[1]?.reversalOf).toBe(first.transaction.publicId);
      expect(db.balances.get(source.publicId)).toBe(10_000n);
    });

    it('does not post a second reversal when the same row is processed again', async () => {
      await transferFunds.execute(failingInput);
      await drainOutbox();
      db.outbox[0]!.status = 'PENDING';
      await drainOutbox();

      expect(db.transactions.filter((item) => item.type === 'REVERSAL')).toHaveLength(1);
      expect(db.outbox[0]?.status).toBe('PROCESSED');
    });

    it('is idempotent when the system reversal runs twice', async () => {
      const first = await transferFunds.execute(failingInput);
      await drainOutbox();
      const reversal = db.transactions.find((item) => item.type === 'REVERSAL');
      const again = await reverseInconsistentTransfer.execute({
        transactionPublicId: first.transaction.publicId,
      });

      expect(again.created).toBe(false);
      expect(again.reversal.publicId).toBe(reversal?.publicId);
      expect(db.transactions).toHaveLength(2);
    });

    it('still refuses the transfer when the sender has no funds', async () => {
      await expect(
        transferFunds.execute({ ...failingInput, amount: 10_001n }),
      ).rejects.toBeInstanceOf(InsufficientFundsError);
      expect(db.transactions).toHaveLength(0);
      expect(db.outbox).toHaveLength(0);
    });
  });
});
