import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ListAccountTransactions } from './listAccountTransactions.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { encodeMovementCursor } from '@/modules/ledger/domain/movementCursor.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import {
  LedgerRepository,
  type AccountMovement,
  type AccountMovementCursor,
  type AccountMovementPage,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';

class FakeAccountRepository extends AccountRepository {
  constructor(private readonly account: Account | null) {
    super();
  }

  async openUserAccount(): Promise<Account> {
    throw new Error('not implemented');
  }

  async openSystemAccount(): Promise<Account> {
    throw new Error('not implemented');
  }

  async findByPublicId(): Promise<Account | null> {
    throw new Error('not implemented');
  }

  async findByType(): Promise<Account | null> {
    throw new Error('not implemented');
  }

  async findByUserId(userId: string): Promise<Account | null> {
    return this.account?.userId === userId ? this.account : null;
  }

  async findByAccountNumber(): Promise<Account | null> {
    throw new Error('not implemented');
  }

  async getBalance(): Promise<bigint> {
    throw new Error('not implemented');
  }

  async lockByPublicIds(): Promise<Account[]> {
    throw new Error('not implemented');
  }
}

class FakeLedgerRepository extends LedgerRepository {
  constructor(private readonly movements: Array<AccountMovement & { entryId: bigint }>) {
    super();
  }

  async post(): Promise<Transaction> {
    throw new Error('not implemented');
  }

  async findByPublicId(): Promise<Transaction | null> {
    throw new Error('not implemented');
  }

  async findCompensationOf(): Promise<Transaction | null> {
    return null;
  }

  async findRecentForAccount(): Promise<AccountMovement[]> {
    throw new Error('not implemented');
  }

  async findPageForAccount(
    _accountPublicId: string,
    options: { limit: number; cursor?: AccountMovementCursor },
  ): Promise<AccountMovementPage> {
    const sorted = [...this.movements].sort((left, right) => {
      const byTime = right.createdAt.getTime() - left.createdAt.getTime();
      if (byTime !== 0) {
        return byTime;
      }
      return right.entryId > left.entryId ? 1 : right.entryId < left.entryId ? -1 : 0;
    });

    const afterCursor = options.cursor
      ? sorted.filter((movement) => {
          if (movement.createdAt.getTime() < options.cursor!.createdAt.getTime()) {
            return true;
          }
          if (movement.createdAt.getTime() > options.cursor!.createdAt.getTime()) {
            return false;
          }
          return movement.entryId < options.cursor!.entryId;
        })
      : sorted;

    const page = afterCursor.slice(0, options.limit);
    const last = page[page.length - 1];
    const hasMore = afterCursor.length > options.limit && last !== undefined;

    return {
      movements: page,
      nextCursor: hasMore
        ? { createdAt: last.createdAt, entryId: last.entryId }
        : null,
    };
  }
}

const movement = (
  entryId: bigint,
  createdAt: Date,
  accountSuffix = '',
): AccountMovement & { entryId: bigint } => ({
  transactionPublicId: `txn_${entryId}${accountSuffix}`,
  type: TransactionType.DEPOSIT,
  metadata: { method: 'Pix' },
  amount: 100n,
  balanceAfter: entryId * 100n,
  createdAt,
  reversalOf: null,
  refunded: false,
  reversed: false,
  entryId,
});

describe('ListAccountTransactions', () => {
  const userId = randomUUID();
  const account: Account = {
    publicId: 'acc_user',
    userId,
    type: AccountType.USER,
    accountNumber: '10000000-8',
    createdAt: new Date(),
  };

  it('returns the first page and a cursor when more movements remain', async () => {
    const newer = new Date('2026-11-30T12:00:00.000Z');
    const older = new Date('2026-11-29T12:00:00.000Z');
    const list = new ListAccountTransactions(
      new FakeAccountRepository(account),
      new FakeLedgerRepository([
        movement(1n, older),
        movement(3n, newer),
        movement(2n, newer),
        movement(4n, new Date('2026-11-28T12:00:00.000Z')),
      ]),
    );

    const first = await list.execute({ userId, limit: 2 });

    expect(first.movements.map((item) => item.transactionPublicId)).toEqual([
      'txn_3',
      'txn_2',
    ]);
    expect(first.nextCursor).toBe(
      encodeMovementCursor({ createdAt: newer, entryId: 2n }),
    );
  });

  it('returns the next page from a cursor and null when the list ends', async () => {
    const newer = new Date('2026-11-30T12:00:00.000Z');
    const mid = new Date('2026-11-29T12:00:00.000Z');
    const oldest = new Date('2026-11-28T12:00:00.000Z');
    const list = new ListAccountTransactions(
      new FakeAccountRepository(account),
      new FakeLedgerRepository([
        movement(3n, newer),
        movement(2n, newer),
        movement(1n, mid),
        movement(4n, oldest),
      ]),
    );

    const second = await list.execute({
      userId,
      limit: 2,
      cursor: { createdAt: newer, entryId: 2n },
    });

    expect(second.movements.map((item) => item.transactionPublicId)).toEqual([
      'txn_1',
      'txn_4',
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it('fails when the user has no account', async () => {
    const list = new ListAccountTransactions(
      new FakeAccountRepository(null),
      new FakeLedgerRepository([]),
    );

    await expect(list.execute({ userId })).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
  });
});
