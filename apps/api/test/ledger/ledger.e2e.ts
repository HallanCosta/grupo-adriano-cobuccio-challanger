import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { DrizzleUnitOfWork } from '@/shared/infra/database/drizzleUnitOfWork.js';
import { runMigrations } from '@/shared/infra/database/migrator.js';
import * as schema from '@/shared/infra/database/schema.js';
import { users } from '@/shared/infra/database/schema.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import {
  AccountType,
  SYSTEM_ACCOUNT_OPENING_CENTS,
} from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { UnbalancedTransactionError } from '@/modules/ledger/domain/errors/unbalancedTransactionError.js';
import {
  PublicIdPrefix,
  publicIdPattern,
} from '@/modules/ledger/domain/publicId.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { DrizzleAccountRepository } from '@/modules/ledger/infra/persistence/drizzleAccountRepository.js';
import { DrizzleLedgerRepository } from '@/modules/ledger/infra/persistence/drizzleLedgerRepository.js';
import { seedSystemLedger } from '@/modules/ledger/infra/persistence/seedSystemLedger.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const requireDatabaseUrl = (): string => {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }
  return url;
};

describe('ledger (e2e)', () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let accounts: DrizzleAccountRepository;
  let ledger: DrizzleLedgerRepository;
  let uow: DrizzleUnitOfWork;

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: requireDatabaseUrl() });
    db = drizzle(pool, { schema });
    accounts = new DrizzleAccountRepository(db);
    ledger = new DrizzleLedgerRepository(db);
    uow = new DrizzleUnitOfWork(db);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await resetDatabase(pool);
  });

  const systemAccounts = async () => {
    const cash = await accounts.findByType(AccountType.EXTERNAL_CASH);
    const equity = await accounts.findByType(AccountType.SYSTEM_EQUITY);
    if (!cash || !equity) {
      throw new Error('System accounts were not seeded');
    }
    return { cash, equity };
  };

  const openAccount = async (email: string): Promise<Account> => {
    const inserted = await db
      .insert(users)
      .values({
        name: 'Test User',
        email,
        passwordHash: 'not-a-real-hash',
      })
      .returning();
    const user = inserted[0];
    if (!user) {
      throw new Error('Failed to insert user');
    }
    return uow.run((tx) => accounts.openUserAccount(user.id, tx));
  };

  const postFromCash = (cash: Account, account: Account, cents: bigint) =>
    uow.run((tx) =>
      ledger.post(
        {
          type: TransactionType.OPENING,
          postings: [
            { accountPublicId: cash.publicId, amount: -cents },
            { accountPublicId: account.publicId, amount: cents },
          ],
        },
        tx,
      ),
    );

  it('seeds EXTERNAL_CASH with 300000000 cents against SYSTEM_EQUITY', async () => {
    const { cash, equity } = await systemAccounts();

    expect(cash.userId).toBeNull();
    expect(equity.userId).toBeNull();
    expect(cash.publicId).toMatch(publicIdPattern(PublicIdPrefix.account));
    expect(equity.publicId).toMatch(publicIdPattern(PublicIdPrefix.account));

    expect(await accounts.getBalance(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS,
    );
    expect(await accounts.getBalance(equity.publicId)).toBe(
      -SYSTEM_ACCOUNT_OPENING_CENTS,
    );

    const { rows: transactionRows } = await pool.query(
      `SELECT txn.public_id, txn.type, txn.metadata
       FROM transactions txn`,
    );

    expect(transactionRows).toHaveLength(1);
    expect(transactionRows[0].type).toBe('OPENING');
    expect(transactionRows[0].public_id).toMatch(
      publicIdPattern(PublicIdPrefix.transaction),
    );
    expect(transactionRows[0].metadata).toEqual({ source: 'system_seed' });

    const { rows: entryRows } = await pool.query(
      `SELECT ledger.public_id, ledger.amount, ledger.balance_after, account.type, account.public_id AS account_public_id
       FROM ledger_entries ledger
       JOIN accounts account ON account.id = ledger.account_id
       JOIN transactions txn ON txn.id = ledger.transaction_id
       WHERE txn.public_id = $1
       ORDER BY account.type`,
      [transactionRows[0].public_id],
    );
    expect(entryRows).toHaveLength(2);

    const byId = (left: string, right: string) => left.localeCompare(right);

    expect(entryRows.map((row) => row.account_public_id).sort(byId)).toEqual(
      [cash.publicId, equity.publicId].sort(byId),
    );
    expect(
      entryRows.every((row) =>
        publicIdPattern(PublicIdPrefix.ledgerEntry).test(row.public_id),
      ),
    ).toBe(true);

    const amounts = entryRows.map((row) => BigInt(row.amount));

    expect(amounts.reduce((sum, amount) => sum + amount, 0n)).toBe(0n);
    expect(new Set(entryRows.map((row) => row.account_public_id)).size).toBe(2);

    const cashEntry = entryRows.find((row) => row.type === 'EXTERNAL_CASH');
    const equityEntry = entryRows.find((row) => row.type === 'SYSTEM_EQUITY');

    expect(BigInt(cashEntry.amount)).toBe(SYSTEM_ACCOUNT_OPENING_CENTS);
    expect(BigInt(cashEntry.balance_after)).toBe(SYSTEM_ACCOUNT_OPENING_CENTS);
    expect(BigInt(equityEntry.amount)).toBe(-SYSTEM_ACCOUNT_OPENING_CENTS);
    expect(BigInt(equityEntry.balance_after)).toBe(
      -SYSTEM_ACCOUNT_OPENING_CENTS,
    );
  });

  it('does not mint a second opening when seed or migrate runs again', async () => {
    const count = async () => {
      const { rows } = await pool.query(
        'SELECT count(*)::int AS total FROM transactions',
      );
      return rows[0].total;
    };

    expect(await count()).toBe(1);

    await seedSystemLedger(db);
    await seedSystemLedger(db);
    await runMigrations(requireDatabaseUrl());

    expect(await count()).toBe(1);

    const { cash, equity } = await systemAccounts();
    expect(await accounts.getBalance(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS,
    );
    expect(await accounts.getBalance(equity.publicId)).toBe(
      -SYSTEM_ACCOUNT_OPENING_CENTS,
    );
    const { rows } = await pool.query(
      'SELECT count(*)::int AS total FROM accounts WHERE type IN ($1, $2)',
      ['EXTERNAL_CASH', 'SYSTEM_EQUITY'],
    );
    expect(rows[0].total).toBe(2);
  });

  it('reads a new USER balance as 0 and stores an acc_ public_id', async () => {
    const account = await openAccount('account@example.com');

    expect(account.publicId).toMatch(publicIdPattern(PublicIdPrefix.account));
    expect(await accounts.getBalance(account.publicId)).toBe(0n);

    const { rows } = await pool.query(
      `SELECT count(*)::int AS total
       FROM ledger_entries ledger
       JOIN accounts account ON account.id = ledger.account_id
       WHERE account.public_id = $1`,
      [account.publicId],
    );

    expect(rows[0].total).toBe(0);

    const columns = await pool.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_name = 'accounts' AND column_name = 'balance'`,
    );

    expect(columns.rows).toEqual([]);
  });

  it('computes balance_after correctly across consecutive postings', async () => {
    const { cash } = await systemAccounts();
    const account = await openAccount('consecutive@example.com');

    const first = await postFromCash(cash, account, 10n);
    const second = await postFromCash(cash, account, 20n);

    const cashEntry = (transaction: typeof first, amount: bigint) => {
      const entry = transaction.entries.find(
        (item) => item.accountPublicId === cash.publicId,
      );
      expect(entry?.amount).toBe(amount);
      return entry!;
    };

    expect(cashEntry(first, -10n).balanceAfter).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 10n,
    );
    expect(cashEntry(second, -20n).balanceAfter).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 30n,
    );

    const accountFirst = first.entries.find(
      (item) => item.accountPublicId === account.publicId,
    );

    const accountSecond = second.entries.find(
      (item) => item.accountPublicId === account.publicId,
    );

    expect(accountFirst?.balanceAfter).toBe(10n);
    expect(accountSecond?.balanceAfter).toBe(30n);
    expect(await accounts.getBalance(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 30n,
    );
    expect(await accounts.getBalance(account.publicId)).toBe(30n);
  });

  it('does not compute a wrong balance_after when two postings hit the same account at once', async () => {
    const { cash } = await systemAccounts();

    const accountA = await openAccount('concurrent-a@example.com');
    const accountB = await openAccount('concurrent-b@example.com');

    await Promise.all([
      postFromCash(cash, accountA, 100n),
      postFromCash(cash, accountB, 200n),
    ]);

    expect(await accounts.getBalance(cash.publicId)).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 300n,
    );
    expect(await accounts.getBalance(accountA.publicId)).toBe(100n);
    expect(await accounts.getBalance(accountB.publicId)).toBe(200n);

    const { rows } = await pool.query(
      `SELECT ledger.amount, ledger.balance_after
       FROM ledger_entries ledger
       JOIN accounts account ON account.id = ledger.account_id
       WHERE account.public_id = $1
       ORDER BY ledger.id`,
      [cash.publicId],
    );
    expect(rows).toHaveLength(3);

    let running = 0n;
    for (const row of rows) {
      running += BigInt(row.amount);
      expect(BigInt(row.balance_after)).toBe(running);
    }
    expect(running).toBe(SYSTEM_ACCOUNT_OPENING_CENTS - 300n);
  });

  it('reconciles the last balance_after with the sum of amounts for every account', async () => {
    const { cash } = await systemAccounts();
    const account = await openAccount('reconcile@example.com');

    await postFromCash(cash, account, 50n);
    await postFromCash(cash, account, 25n);

    const { rows } = await pool.query(
      `SELECT account.public_id,
              (
                SELECT ledger.balance_after
                FROM ledger_entries ledger
                WHERE ledger.account_id = account.id
                ORDER BY ledger.id DESC
                LIMIT 1
              ) AS last_balance,
              (
                SELECT coalesce(sum(ledger.amount), 0)
                FROM ledger_entries ledger
                WHERE ledger.account_id = account.id
              ) AS sum_amount
       FROM accounts account`,
    );

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const sumAmount = BigInt(row.sum_amount);
      if (row.last_balance === null) {
        expect(sumAmount).toBe(0n);
        continue;
      }
      expect(BigInt(row.last_balance)).toBe(sumAmount);
    }
  });

  it('rejects updates and deletes of posted ledger entries', async () => {
    await expect(
      pool.query('UPDATE ledger_entries SET amount = 1'),
    ).rejects.toThrow(/ledger_entries are immutable/);

    await expect(pool.query('DELETE FROM ledger_entries')).rejects.toThrow(
      /ledger_entries are immutable/,
    );
  });

  it('rejects an unbalanced posting and a missing account', async () => {
    const { cash, equity } = await systemAccounts();

    await expect(
      uow.run((tx) =>
        ledger.post(
          {
            type: TransactionType.OPENING,
            postings: [
              { accountPublicId: cash.publicId, amount: 10n },
              { accountPublicId: equity.publicId, amount: -5n },
            ],
          },
          tx,
        ),
      ),
    ).rejects.toBeInstanceOf(UnbalancedTransactionError);

    await expect(
      uow.run((tx) =>
        ledger.post(
          {
            type: TransactionType.OPENING,
            postings: [
              { accountPublicId: cash.publicId, amount: 10n },
              {
                accountPublicId: 'acc_00000000-0000-7000-8000-000000000000',
                amount: -10n,
              },
            ],
          },
          tx,
        ),
      ),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
  });
});
