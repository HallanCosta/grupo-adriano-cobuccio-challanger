import { randomUUIDv7, randomUUID } from 'node:crypto';
import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import {
  LedgerRepository,
  type AccountMovement,
  type AccountMovementPage,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { RECENT_ACCOUNT_TRANSACTIONS_LIMIT } from '@/modules/ledger/domain/accountMovements.js';
import { GetAccount } from './getAccount.js';

class FakeAccountRepository extends AccountRepository {
  account: Account | null = null;
  balances = new Map<string, bigint>();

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

  async findByAccountNumber(accountNumber: string): Promise<Account | null> {
    return this.account?.accountNumber === accountNumber ? this.account : null;
  }

  async getBalance(accountPublicId: string): Promise<bigint> {
    return this.balances.get(accountPublicId) ?? 0n;
  }

  async lockByPublicIds(): Promise<Account[]> {
    throw new Error('not implemented');
  }
}

class FakeLedgerRepository extends LedgerRepository {
  movements: AccountMovement[] = [];

  async post(): Promise<Transaction> {
    throw new Error('not implemented');
  }

  async findByPublicId(): Promise<Transaction | null> {
    throw new Error('not implemented');
  }

  async findCompensationOf(): Promise<Transaction | null> {
    return null;
  }

  async findRecentForAccount(
    _accountPublicId: string,
    limit: number,
  ): Promise<AccountMovement[]> {
    return this.movements.slice(0, limit);
  }

  async findPageForAccount(
    accountPublicId: string,
    options: { limit: number },
  ): Promise<AccountMovementPage> {
    const movements = await this.findRecentForAccount(
      accountPublicId,
      options.limit,
    );
    return { movements, nextCursor: null };
  }
}

describe('GetAccount', () => {
  const userId = randomUUID();
  const account: Account = {
    publicId: `acc_${randomUUIDv7()}`,
    userId,
    type: AccountType.USER,
    accountNumber: '10000000-8',
    createdAt: new Date(),
  };
  let accounts: FakeAccountRepository;
  let ledger: FakeLedgerRepository;
  let getAccount: GetAccount;

  beforeEach(() => {
    accounts = new FakeAccountRepository();
    ledger = new FakeLedgerRepository();
    accounts.account = account;
    accounts.balances.set(account.publicId, 0n);
    getAccount = new GetAccount(accounts, ledger);
  });

  it('returns a zero balance and no movements for a new account', async () => {
    const result = await getAccount.execute(userId);

    expect(result).toEqual({
      accountPublicId: account.publicId,
      accountNumber: '10000000-8',
      balance: 0n,
      movements: [],
    });
  });

  it('returns the current balance and the most recent movements', async () => {
    accounts.balances.set(account.publicId, 700n);
    ledger.movements = Array.from({ length: 8 }, (_, index) => {
      const position = 8 - index;
      return {
        transactionPublicId: `txn_${position}`,
        type: TransactionType.DEPOSIT,
        metadata: { method: 'Pix' },
        amount: 100n,
        balanceAfter: BigInt(position) * 100n,
        createdAt: new Date(2026, 0, position),
        reversalOf: null,
        refunded: false,
        reversed: false,
      };
    });

    const result = await getAccount.execute(userId);

    expect(result.accountNumber).toBe('10000000-8');
    expect(result.balance).toBe(700n);
    expect(result.movements).toHaveLength(RECENT_ACCOUNT_TRANSACTIONS_LIMIT);
    expect(
      result.movements.map((movement) => movement.transactionPublicId),
    ).toEqual(['txn_8', 'txn_7', 'txn_6', 'txn_5', 'txn_4', 'txn_3']);
  });

  it('throws when the user has no account', async () => {
    accounts.account = null;

    await expect(getAccount.execute(userId)).rejects.toBeInstanceOf(
      AccountNotFoundError,
    );
  });
});
