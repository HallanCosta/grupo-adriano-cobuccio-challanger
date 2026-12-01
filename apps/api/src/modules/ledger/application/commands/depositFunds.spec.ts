import { randomUUIDv7, randomUUID } from 'node:crypto';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import {
  AccountType,
  SYSTEM_ACCOUNT_OPENING_CENTS,
} from '@/modules/ledger/domain/accountType.js';
import { DepositMethod } from '@/modules/ledger/domain/depositMethod.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import { InsufficientSystemFundsError } from '@/modules/ledger/domain/errors/insufficientSystemFundsError.js';
import { hashDepositRequest } from '@/modules/ledger/domain/idempotency.js';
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
import { DepositFunds } from './depositFunds.js';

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

  async findByPublicId(
    publicId: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    return (
      this.store(tx).accounts.find(
        (account) => account.publicId === publicId,
      ) ?? null
    );
  }

  async findByType(
    type: AccountType,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    return (
      this.store(tx).accounts.find((account) => account.type === type) ?? null
    );
  }

  async findByUserId(
    userId: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    return (
      this.store(tx).accounts.find((account) => account.userId === userId) ??
      null
    );
  }

  async findByAccountNumber(
    accountNumber: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    return (
      this.store(tx).accounts.find(
        (account) => account.accountNumber === accountNumber,
      ) ?? null
    );
  }

  async getBalance(
    accountPublicId: string,
    tx?: TransactionContext,
  ): Promise<bigint> {
    return this.store(tx).balances.get(accountPublicId) ?? 0n;
  }

  async lockByPublicIds(
    publicIds: string[],
    tx: TransactionContext,
  ): Promise<Account[]> {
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

  async post(
    input: PostTransactionInput,
    tx: TransactionContext,
  ): Promise<Transaction> {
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

  async findByPublicId(
    publicId: string,
    tx?: TransactionContext,
  ): Promise<Transaction | null> {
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
  ): Promise<void> {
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

describe('DepositFunds', () => {
  const userId = randomUUID();
  let db: FakeDatabase;
  let account: Account;
  let cash: Account;
  let accountEvents: FakeAccountEventPublisher;
  let depositFunds: DepositFunds;

  const input = {
    userId,
    amount: 10_000n,
    method: DepositMethod.PIX,
    idempotencyKey: 'dep-1',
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
    account = {
      publicId: `acc_${randomUUIDv7()}`,
      userId,
      type: AccountType.USER,
      accountNumber: '10000001-7',
      createdAt: new Date(),
    };
    db.accounts.push(cash, account);
    db.balances.set(cash.publicId, SYSTEM_ACCOUNT_OPENING_CENTS);
    db.balances.set(account.publicId, 0n);
    accountEvents = new FakeAccountEventPublisher();
    depositFunds = new DepositFunds(
      new FakeUnitOfWork(db),
      new FakeAccountRepository(db),
      new FakeLedgerRepository(db),
      new FakeIdempotencyKeyRepository(db),
      accountEvents,
    );
  });

  it('posts a balanced deposit and credits the user account', async () => {
    const result = await depositFunds.execute(input);

    expect(result.replayed).toBe(false);
    expect(result.method).toBe(DepositMethod.PIX);
    expect(result.accountPublicId).toBe(account.publicId);
    expect(result.accountBalanceAfter).toBe(10_000n);
    expect(result.transaction.publicId).toMatch(/^txn_/);
    expect(result.transaction.type).toBe('DEPOSIT');
    expect(result.transaction.metadata).toEqual({ method: 'Pix' });
    expect(result.transaction.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountPublicId: cash.publicId,
          amount: -10_000n,
          balanceAfter: SYSTEM_ACCOUNT_OPENING_CENTS - 10_000n,
        }),
        expect.objectContaining({
          accountPublicId: account.publicId,
          amount: 10_000n,
          balanceAfter: 10_000n,
        }),
      ]),
    );
    expect(db.balances.get(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 10_000n,
    );
    expect(db.balances.get(account.publicId)).toBe(10_000n);
    expect(db.transactions).toHaveLength(1);
  });

  it('adds the amount to a negative account balance', async () => {
    db.balances.set(account.publicId, -5_000n);

    const result = await depositFunds.execute(input);

    expect(result.accountBalanceAfter).toBe(5_000n);
    expect(db.balances.get(account.publicId)).toBe(5_000n);
  });

  it('accumulates balance_after across several deposits', async () => {
    await depositFunds.execute({ ...input, amount: 50n, idempotencyKey: 'a' });
    await depositFunds.execute({ ...input, amount: 25n, idempotencyKey: 'b' });
    const third = await depositFunds.execute({
      ...input,
      amount: 10n,
      idempotencyKey: 'c',
    });

    expect(third.accountBalanceAfter).toBe(85n);
    expect(db.balances.get(account.publicId)).toBe(85n);
    expect(db.balances.get(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 85n,
    );
    expect(db.transactions).toHaveLength(3);
  });

  it('refuses a deposit that would take EXTERNAL_CASH below zero', async () => {
    await expect(
      depositFunds.execute({
        ...input,
        amount: SYSTEM_ACCOUNT_OPENING_CENTS + 1n,
      }),
    ).rejects.toBeInstanceOf(InsufficientSystemFundsError);

    expect(db.transactions).toHaveLength(0);
    expect(db.balances.get(cash.publicId)).toBe(SYSTEM_ACCOUNT_OPENING_CENTS);
    expect(db.balances.get(account.publicId)).toBe(0n);
    expect(db.keys).toHaveLength(0);
  });

  it('returns the original transaction on an idempotent retry', async () => {
    const first = await depositFunds.execute(input);
    const second = await depositFunds.execute(input);

    expect(second.replayed).toBe(true);
    expect(second.transaction.publicId).toBe(first.transaction.publicId);
    expect(second.accountBalanceAfter).toBe(first.accountBalanceAfter);
    expect(db.transactions).toHaveLength(1);
    expect(db.balances.get(account.publicId)).toBe(10_000n);
    expect(hashDepositRequest(input.amount, input.method)).toHaveLength(64);
  });

  it('rejects the same idempotency key with a different payload', async () => {
    await depositFunds.execute(input);

    await expect(
      depositFunds.execute({ ...input, amount: 20_000n }),
    ).rejects.toBeInstanceOf(IdempotencyKeyConflictError);
    expect(db.transactions).toHaveLength(1);
    expect(db.balances.get(account.publicId)).toBe(10_000n);
  });

  it('fails when the user has no account', async () => {
    db.accounts = db.accounts.filter(
      (account) => account.type !== AccountType.USER,
    );

    await expect(depositFunds.execute(input)).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
    expect(db.transactions).toHaveLength(0);
  });

  it('publishes account.updated for the credited user after commit', async () => {
    const result = await depositFunds.execute(input);

    expect(accountEvents.events).toEqual([
      {
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: account.publicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: 'DEPOSIT',
        amount: 10_000,
        method: 'Pix',
      },
    ]);
  });

  it('does not publish account.updated when the deposit is replayed', async () => {
    await depositFunds.execute(input);
    accountEvents.events.length = 0;

    const second = await depositFunds.execute(input);

    expect(second.replayed).toBe(true);
    expect(accountEvents.events).toEqual([]);
  });

});
