import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import {
  type Database,
  type DatabaseTransaction,
  toDatabaseTransaction,
} from '@/shared/infra/database/database.js';
import { isUniqueViolation } from '@/shared/infra/database/postgresErrors.js';
import {
  type AccountRow,
  accounts,
  ledgerEntries,
} from '@/shared/infra/database/schema.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import { formatAccountNumber } from '@/modules/ledger/domain/accountNumber.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import {
  PublicIdPrefix,
  generatePublicId,
} from '@/modules/ledger/domain/publicId.js';

const toAccount = (row: AccountRow): Account => ({
  publicId: row.publicId,
  userId: row.userId,
  type: row.type,
  accountNumber: row.accountNumber,
  createdAt: row.createdAt,
});

const allocateAccountNumber = async (
  tx: DatabaseTransaction,
): Promise<string> => {
  const result = await tx.execute(
    sql`select nextval('account_number_seq')::text as serial`,
  );
  const row = nextvalRow(result);
  return formatAccountNumber(BigInt(row.serial));
};

const nextvalRow = (result: unknown): { serial: string } => {
  const rows = Array.isArray(result)
    ? result
    : (result as { rows?: unknown[] }).rows;
  const row = rows?.[0] as { serial?: string } | undefined;
  if (!row?.serial) {
    throw new Error('Failed to allocate an account number');
  }
  return { serial: row.serial };
};

@Injectable()
export class DrizzleAccountRepository extends AccountRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {
    super();
  }

  async openUserAccount(
    userId: string,
    tx: TransactionContext,
  ): Promise<Account> {
    const rows = await toDatabaseTransaction(tx)
      .insert(accounts)
      .values({
        publicId: generatePublicId(PublicIdPrefix.account),
        userId,
        type: AccountType.USER,
        accountNumber: await allocateAccountNumber(toDatabaseTransaction(tx)),
      })
      .returning();
    const account = rows[0];
    if (!account) {
      throw new Error('Failed to insert USER account');
    }
    return toAccount(account);
  }

  async openSystemAccount(
    type: AccountType,
    tx: TransactionContext,
    options: { accountNumber?: string } = {},
  ): Promise<Account> {
    if (type === AccountType.USER) {
      throw new Error('USER is not a system account');
    }

    const existing = await this.findByType(type, tx);
    if (existing) {
      return existing;
    }

    try {
      const rows = await toDatabaseTransaction(tx)
        .insert(accounts)
        .values({
          publicId: generatePublicId(PublicIdPrefix.account),
          userId: null,
          type,
          accountNumber:
            options.accountNumber ??
            (await allocateAccountNumber(toDatabaseTransaction(tx))),
        })
        .returning();
      const account = rows[0];
      if (!account) {
        throw new Error('Failed to insert system account');
      }
      return toAccount(account);
    } catch (error) {
      if (isUniqueViolation(error, 'accounts_system_type_unique')) {
        const raced = await this.findByType(type, tx);
        if (raced) {
          return raced;
        }
      }
      throw error;
    }
  }

  async findByPublicId(
    publicId: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    const rows = await this.conn(tx)
      .select()
      .from(accounts)
      .where(eq(accounts.publicId, publicId))
      .limit(1);
    const row = rows[0];
    return row ? toAccount(row) : null;
  }

  async findByType(
    type: AccountType,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    const rows = await this.conn(tx)
      .select()
      .from(accounts)
      .where(eq(accounts.type, type))
      .limit(1);
    const row = rows[0];
    return row ? toAccount(row) : null;
  }

  async findByUserId(
    userId: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    const rows = await this.conn(tx)
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId))
      .limit(1);
    const row = rows[0];
    return row ? toAccount(row) : null;
  }

  async findByAccountNumber(
    accountNumber: string,
    tx?: TransactionContext,
  ): Promise<Account | null> {
    const rows = await this.conn(tx)
      .select()
      .from(accounts)
      .where(eq(accounts.accountNumber, accountNumber))
      .limit(1);
    const row = rows[0];
    return row ? toAccount(row) : null;
  }

  async getBalance(
    accountPublicId: string,
    tx?: TransactionContext,
  ): Promise<bigint> {
    const conn = this.conn(tx);
    const accountRows = await conn
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.publicId, accountPublicId))
      .limit(1);
    const account = accountRows[0];
    if (!account) {
      throw new AccountNotFoundError();
    }

    const entryRows = await conn
      .select({ balanceAfter: ledgerEntries.balanceAfter })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.accountId, account.id))
      .orderBy(desc(ledgerEntries.id))
      .limit(1);
    const entry = entryRows[0];
    return entry?.balanceAfter ?? 0n;
  }

  async lockByPublicIds(
    publicIds: string[],
    tx: TransactionContext,
  ): Promise<Account[]> {
    const uniqueIds = [...new Set(publicIds)];
    if (uniqueIds.length === 0) {
      return [];
    }

    const rows = await toDatabaseTransaction(tx)
      .select()
      .from(accounts)
      .where(inArray(accounts.publicId, uniqueIds))
      .orderBy(asc(accounts.id))
      .for('update');

    if (rows.length !== uniqueIds.length) {
      throw new AccountNotFoundError();
    }

    return rows.map(toAccount);
  }

  private conn(tx?: TransactionContext): Database | DatabaseTransaction {
    return tx ? toDatabaseTransaction(tx) : this.db;
  }
}
