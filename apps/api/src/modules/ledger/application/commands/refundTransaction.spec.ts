import { randomUUIDv7, randomUUID } from 'node:crypto';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AlreadyCompensatedError } from '@/modules/ledger/domain/errors/alreadyCompensatedError.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { AlreadyReversedError } from '@/modules/ledger/domain/errors/alreadyReversedError.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import { RefundNotAllowedError } from '@/modules/ledger/domain/errors/refundNotAllowedError.js';
import { RefundNotSupportedError } from '@/modules/ledger/domain/errors/refundNotSupportedError.js';
import { TransactionNotFoundError } from '@/modules/ledger/domain/errors/transactionNotFoundError.js';
import { hashRefundRequest } from '@/modules/ledger/domain/idempotency.js';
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
import type { LedgerEntry } from '@/modules/ledger/domain/ledgerEntry.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { RefundTransaction } from './refundTransaction.js';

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
  transactions: Transaction[] = [];
  keys: IdempotencyRecord[] = [];
  nextKeyId = 1n;
}

class FakeUnitOfWork extends UnitOfWork {
  constructor(private readonly db: FakeDatabase) {
    super();
  }

  async run<T>(work: (tx: TransactionContext) => Promise<T>): Promise<T> {
    const snapshot: FakeDatabase = {
      accounts: [...this.db.accounts],
      balances: new Map(this.db.balances),
      transactions: this.db.transactions.map((transaction) => ({
        ...transaction,
        entries: [...transaction.entries],
      })),
      keys: this.db.keys.map((record) => ({ ...record })),
      nextKeyId: this.db.nextKeyId,
    };
    const tx = { db: snapshot } as unknown as FakeTx;
    const result = await work(tx);
    this.db.accounts = snapshot.accounts;
    this.db.balances = snapshot.balances;
    this.db.transactions = snapshot.transactions;
    this.db.keys = snapshot.keys;
    this.db.nextKeyId = snapshot.nextKeyId;
    return result;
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
        throw new Error(`Account ${publicId} not found`);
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
    if (
      input.reversalOf &&
      db.transactions.some((item) => item.reversalOf === input.reversalOf)
    ) {
      throw new AlreadyCompensatedError();
    }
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
            item.type === 'REFUND',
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


class FakeAccountEventPublisher extends AccountEventPublisher {
  readonly events: AccountUpdatedEvent[] = [];

  publish(event: AccountUpdatedEvent): void {
    this.events.push(event);
  }

  subscribe(): () => void {
    return () => undefined;
  }
}

describe('RefundTransaction', () => {
  const depositorId = randomUUID();
  const senderId = randomUUID();
  const recipientId = randomUUID();
  let db: FakeDatabase;
  let cash: Account;
  let depositor: Account;
  let source: Account;
  let destination: Account;
  let accountEvents: FakeAccountEventPublisher;
  let refundTransaction: RefundTransaction;

  const post = (
    type: Transaction['type'],
    entries: { account: Account; amount: bigint }[],
    metadata: Record<string, unknown> | null = null,
    reversalOf: string | null = null,
  ): Transaction => {
    const now = new Date();
    const publicId = `txn_${randomUUIDv7()}`;
    const ledgerEntries = entries.map((entry) => {
      const previous = db.balances.get(entry.account.publicId) ?? 0n;
      const balanceAfter = previous + entry.amount;
      db.balances.set(entry.account.publicId, balanceAfter);
      return {
        publicId: `le_${randomUUIDv7()}`,
        transactionPublicId: publicId,
        accountPublicId: entry.account.publicId,
        amount: entry.amount,
        balanceAfter,
        createdAt: now,
      };
    });
    const transaction: Transaction = {
      publicId,
      type,
      metadata,
      reversalOf,
      entries: ledgerEntries,
      createdAt: now,
    };
    db.transactions.push(transaction);
    return transaction;
  };

  beforeEach(() => {
    db = new FakeDatabase();
    cash = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: null,
      type: AccountType.EXTERNAL_CASH,
      accountNumber: '10000000-8',
      createdAt: new Date(),
    };
    depositor = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: depositorId,
      type: AccountType.USER,
      accountNumber: '10000001-7',
      createdAt: new Date(),
    };
    source = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: senderId,
      type: AccountType.USER,
      accountNumber: '10000002-6',
      createdAt: new Date(),
    };
    destination = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: recipientId,
      type: AccountType.USER,
      accountNumber: '10000003-5',
      createdAt: new Date(),
    };
    db.accounts.push(cash, depositor, source, destination);
    db.balances.set(cash.publicId, 1_000_000n);
    db.balances.set(depositor.publicId, 0n);
    db.balances.set(source.publicId, 0n);
    db.balances.set(destination.publicId, 0n);
    accountEvents = new FakeAccountEventPublisher();
    refundTransaction = new RefundTransaction(
      new FakeUnitOfWork(db),
      new FakeAccountRepository(db),
      new FakeLedgerRepository(db),
      new FakeIdempotencyKeyRepository(db),
      accountEvents,
    );
  });

  it('refunds a deposit with opposite entries and may drive the balance negative', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -4_000n },
        { account: depositor, amount: 4_000n },
      ],
      { method: 'Pix' },
    );
    // Spend part of the deposit so the refund goes negative.
    db.balances.set(depositor.publicId, 1_000n);

    const result = await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-dep-1',
    });

    expect(result.replayed).toBe(false);
    expect(result.originalPublicId).toBe(deposit.publicId);
    expect(result.originalType).toBe('DEPOSIT');
    expect(result.amount).toBe(4_000n);
    expect(result.accountPublicId).toBe(depositor.publicId);
    expect(result.accountBalanceAfter).toBe(-3_000n);
    expect(result.transaction.type).toBe('REFUND');
    expect(result.transaction.reversalOf).toBe(deposit.publicId);
    expect(result.transaction.metadata).toEqual({
      originalType: 'DEPOSIT',
      originalTransactionPublicId: deposit.publicId,
      reason: 'user_request',
      initiatedBy: 'user',
      method: 'Pix',
    });
    expect(result.transaction.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountPublicId: depositor.publicId,
          amount: -4_000n,
          balanceAfter: -3_000n,
        }),
        expect.objectContaining({
          accountPublicId: cash.publicId,
          amount: 4_000n,
        }),
      ]),
    );
    expect(db.balances.get(depositor.publicId)).toBe(-3_000n);
  });

  it('refunds a transfer even when the recipient no longer has the amount', async () => {
    db.balances.set(source.publicId, 2_500n);
    const transfer = post(
      TransactionType.TRANSFER,
      [
        { account: source, amount: -2_500n },
        { account: destination, amount: 2_500n },
      ],
      {
        sourceAccountNumber: source.accountNumber,
        destinationAccountNumber: destination.accountNumber,
        sourceDisplayName: 'Hállan Costa',
        destinationDisplayName: 'Maria Silva',
      },
    );
    db.balances.set(destination.publicId, 500n);

    const result = await refundTransaction.execute({
      userId: recipientId,
      transactionPublicId: transfer.publicId,
      idempotencyKey: 'rev-trf-1',
    });

    expect(result.originalType).toBe('TRANSFER');
    expect(result.accountPublicId).toBe(destination.publicId);
    expect(result.accountBalanceAfter).toBe(-2_000n);
    expect(db.balances.get(source.publicId)).toBe(2_500n);
    expect(db.balances.get(destination.publicId)).toBe(-2_000n);
    expect(result.transaction.metadata).toEqual({
      originalType: 'TRANSFER',
      originalTransactionPublicId: transfer.publicId,
      reason: 'user_request',
      initiatedBy: 'user',
      sourceAccountNumber: source.accountNumber,
      destinationAccountNumber: destination.accountNumber,
      sourceDisplayName: 'Hállan Costa',
      destinationDisplayName: 'Maria Silva',
    });
  });

  it('rejects a second refund of the same transaction', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -1_000n },
        { account: depositor, amount: 1_000n },
      ],
      { method: 'Pix' },
    );
    await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-1',
    });

    await expect(
      refundTransaction.execute({
        userId: depositorId,
        transactionPublicId: deposit.publicId,
        idempotencyKey: 'rev-2',
      }),
    ).rejects.toBeInstanceOf(AlreadyRefundedError);
    expect(
      db.transactions.filter((item) => item.type === 'REFUND'),
    ).toHaveLength(1);
  });

  it('rejects refunding a transfer the system already reversed', async () => {
    const transfer = post(
      TransactionType.TRANSFER,
      [
        { account: source, amount: -2_500n },
        { account: destination, amount: 2_500n },
      ],
      { destinationAccountNumber: destination.accountNumber },
    );
    post(
      TransactionType.REVERSAL,
      [
        { account: source, amount: 2_500n },
        { account: destination, amount: -2_500n },
      ],
      { initiatedBy: 'system', reason: 'inconsistency' },
      transfer.publicId,
    );

    await expect(
      refundTransaction.execute({
        userId: recipientId,
        transactionPublicId: transfer.publicId,
        idempotencyKey: 'rev-after-system',
      }),
    ).rejects.toBeInstanceOf(AlreadyReversedError);
    expect(
      db.transactions.filter((item) => item.type === 'REFUND'),
    ).toHaveLength(0);
  });

  it('maps a lost race on the unique original link to the winner', async () => {
    const transfer = post(
      TransactionType.TRANSFER,
      [
        { account: source, amount: -2_500n },
        { account: destination, amount: 2_500n },
      ],
      { destinationAccountNumber: destination.accountNumber },
    );
    // The system reversal committed first, but is not visible to this
    // transaction's own lookup, so only the unique index catches the clash.
    post(
      TransactionType.REVERSAL,
      [
        { account: source, amount: 2_500n },
        { account: destination, amount: -2_500n },
      ],
      { initiatedBy: 'system' },
      transfer.publicId,
    );
    class RacingLedger extends FakeLedgerRepository {
      override async findCompensationOf(
        originalPublicId: string,
        tx?: TransactionContext,
      ) {
        return tx ? null : super.findCompensationOf(originalPublicId, tx);
      }

      override async post(): Promise<Transaction> {
        throw new AlreadyCompensatedError();
      }
    }
    const racing = new RefundTransaction(
      new FakeUnitOfWork(db),
      new FakeAccountRepository(db),
      new RacingLedger(db),
      new FakeIdempotencyKeyRepository(db),
      accountEvents,
    );

    await expect(
      racing.execute({
        userId: recipientId,
        transactionPublicId: transfer.publicId,
        idempotencyKey: 'rev-race',
      }),
    ).rejects.toBeInstanceOf(AlreadyReversedError);
  });

  it('rejects refunding a refund itself', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -1_000n },
        { account: depositor, amount: 1_000n },
      ],
      { method: 'Pix' },
    );
    const refund = await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-1',
    });

    await expect(
      refundTransaction.execute({
        userId: depositorId,
        transactionPublicId: refund.transaction.publicId,
        idempotencyKey: 'rev-of-rev',
      }),
    ).rejects.toBeInstanceOf(RefundNotSupportedError);
  });

  it('rejects an unknown transaction', async () => {
    await expect(
      refundTransaction.execute({
        userId: depositorId,
        transactionPublicId: `txn_${randomUUIDv7()}`,
        idempotencyKey: 'rev-missing',
      }),
    ).rejects.toBeInstanceOf(TransactionNotFoundError);
    expect(db.keys).toHaveLength(0);
  });

  it('rejects a transfer refund started by the sender', async () => {
    const transfer = post(
      TransactionType.TRANSFER,
      [
        { account: source, amount: -1_000n },
        { account: destination, amount: 1_000n },
      ],
      {
        sourceAccountNumber: source.accountNumber,
        destinationAccountNumber: destination.accountNumber,
        sourceDisplayName: 'Hállan Costa',
        destinationDisplayName: 'Maria Silva',
      },
    );

    await expect(
      refundTransaction.execute({
        userId: senderId,
        transactionPublicId: transfer.publicId,
        idempotencyKey: 'rev-other',
      }),
    ).rejects.toBeInstanceOf(RefundNotAllowedError);
    expect(db.transactions).toHaveLength(1);
    expect(db.balances.get(source.publicId)).toBe(-1_000n);
    expect(db.balances.get(destination.publicId)).toBe(1_000n);
  });

  it('returns the original refund on an idempotent retry', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -1_000n },
        { account: depositor, amount: 1_000n },
      ],
      { method: 'Boleto' },
    );
    const input = {
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-idem',
    };
    const first = await refundTransaction.execute(input);
    const second = await refundTransaction.execute(input);

    expect(second.replayed).toBe(true);
    expect(second.transaction.publicId).toBe(first.transaction.publicId);
    expect(second.accountBalanceAfter).toBe(first.accountBalanceAfter);
    expect(
      db.transactions.filter((item) => item.type === 'REFUND'),
    ).toHaveLength(1);
    expect(hashRefundRequest(deposit.publicId)).toHaveLength(64);
  });

  it('rejects the same idempotency key with a different payload', async () => {
    const first = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -1_000n },
        { account: depositor, amount: 1_000n },
      ],
      { method: 'Pix' },
    );
    const second = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -500n },
        { account: depositor, amount: 500n },
      ],
      { method: 'Pix' },
    );
    await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: first.publicId,
      idempotencyKey: 'shared',
    });

    await expect(
      refundTransaction.execute({
        userId: depositorId,
        transactionPublicId: second.publicId,
        idempotencyKey: 'shared',
      }),
    ).rejects.toBeInstanceOf(IdempotencyKeyConflictError);
    expect(
      db.transactions.filter((item) => item.type === 'REFUND'),
    ).toHaveLength(1);
  });

  it('publishes account.updated only to the depositor for a deposit refund', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -4_000n },
        { account: depositor, amount: 4_000n },
      ],
      { method: 'Pix' },
    );

    const result = await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-dep-events',
    });

    expect(accountEvents.events).toEqual([
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: depositor.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'REFUND',
        originalType: 'DEPOSIT',
        amount: -4_000,
        method: 'Pix',
      },
    ]);
  });

  it('publishes account.updated to both sides of a transfer refund', async () => {
    const transfer = post(
      TransactionType.TRANSFER,
      [
        { account: source, amount: -1_500n },
        { account: destination, amount: 1_500n },
      ],
      {
        sourceAccountNumber: source.accountNumber,
        destinationAccountNumber: destination.accountNumber,
        sourceDisplayName: 'Hállan Costa',
        destinationDisplayName: 'Maria Silva',
      },
    );

    const result = await refundTransaction.execute({
      userId: recipientId,
      transactionPublicId: transfer.publicId,
      idempotencyKey: 'rev-trf-events',
    });

    expect(accountEvents.events).toEqual([
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: source.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'REFUND',
        originalType: 'TRANSFER',
        amount: 1_500,
        counterpartyName: 'Maria Silva',
      },
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: destination.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'REFUND',
        originalType: 'TRANSFER',
        amount: -1_500,
        counterpartyName: 'Hállan Costa',
      },
    ]);
  });

  it('does not publish account.updated when the refund is replayed', async () => {
    const deposit = post(
      TransactionType.DEPOSIT,
      [
        { account: cash, amount: -2_000n },
        { account: depositor, amount: 2_000n },
      ],
      { method: 'Pix' },
    );
    await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-replay',
    });
    accountEvents.events.length = 0;

    const second = await refundTransaction.execute({
      userId: depositorId,
      transactionPublicId: deposit.publicId,
      idempotencyKey: 'rev-replay',
    });

    expect(second.replayed).toBe(true);
    expect(accountEvents.events).toEqual([]);
  });

});
