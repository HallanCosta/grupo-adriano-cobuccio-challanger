import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import {
  type Database,
  type DatabaseTransaction,
  toDatabaseTransaction,
} from '@/shared/infra/database/database.js';
import {
  accounts,
  ledgerEntries,
  transactions,
} from '@/shared/infra/database/schema.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import type { LedgerEntry } from '@/modules/ledger/domain/ledgerEntry.js';
import {
  LedgerRepository,
  type AccountMovement,
  type PostTransactionInput,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { requireBalancedPostings } from '@/modules/ledger/domain/posting.js';
import {
  PublicIdPrefix,
  generatePublicId,
} from '@/modules/ledger/domain/publicId.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';

@Injectable()
export class DrizzleLedgerRepository extends LedgerRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {
    super();
  }

  async post(
    input: PostTransactionInput,
    tx: TransactionContext,
  ): Promise<Transaction> {
    const postings = requireBalancedPostings(input.postings);
    const conn = toDatabaseTransaction(tx);
    const publicIds = postings.map((posting) => posting.accountPublicId);

    const accountRows = await conn
      .select()
      .from(accounts)
      .where(inArray(accounts.publicId, publicIds))
      .orderBy(asc(accounts.id))
      .for('update');

    if (accountRows.length !== new Set(publicIds).size) {
      throw new AccountNotFoundError();
    }

    const accountByPublicId = new Map(
      accountRows.map((row) => [row.publicId, row]),
    );
    const publicIdByInternalId = new Map(
      accountRows.map((row) => [row.id, row.publicId]),
    );

    const insertedTransactions = await conn
      .insert(transactions)
      .values({
        publicId: generatePublicId(PublicIdPrefix.transaction),
        type: input.type,
        metadata: input.metadata ?? null,
      })
      .returning();
    const transaction = insertedTransactions[0];
    if (!transaction) {
      throw new Error('Failed to insert transaction');
    }

    const entryValues = [];
    for (const posting of postings) {
      const account = accountByPublicId.get(posting.accountPublicId);
      if (!account) {
        throw new AccountNotFoundError();
      }

      const lastRows = await conn
        .select({
          balanceAfter: ledgerEntries.balanceAfter,
        })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.accountId, account.id))
        .orderBy(desc(ledgerEntries.id))
        .limit(1);
      const previous = lastRows[0]?.balanceAfter ?? 0n;

      entryValues.push({
        publicId: generatePublicId(PublicIdPrefix.ledgerEntry),
        transactionId: transaction.id,
        accountId: account.id,
        amount: posting.amount,
        balanceAfter: previous + posting.amount,
      });
    }

    const insertedEntries = await conn
      .insert(ledgerEntries)
      .values(entryValues)
      .returning();

    const entries: LedgerEntry[] = insertedEntries.map((row) => {
      const accountPublicId = publicIdByInternalId.get(row.accountId);
      if (!accountPublicId) {
        throw new Error('Posted entry refers to an unexpected account');
      }
      return {
        publicId: row.publicId,
        transactionPublicId: transaction.publicId,
        accountPublicId,
        amount: row.amount,
        balanceAfter: row.balanceAfter,
        createdAt: row.createdAt,
      };
    });

    return {
      publicId: transaction.publicId,
      type: transaction.type,
      metadata: transaction.metadata ?? null,
      entries,
      createdAt: transaction.createdAt,
    };
  }

  async findByPublicId(
    publicId: string,
    tx?: TransactionContext,
  ): Promise<Transaction | null> {
    const conn = this.conn(tx);
    const transactionRows = await conn
      .select()
      .from(transactions)
      .where(eq(transactions.publicId, publicId))
      .limit(1);
    const transaction = transactionRows[0];
    if (!transaction) {
      return null;
    }

    const entryRows = await conn
      .select({
        publicId: ledgerEntries.publicId,
        amount: ledgerEntries.amount,
        balanceAfter: ledgerEntries.balanceAfter,
        createdAt: ledgerEntries.createdAt,
        accountPublicId: accounts.publicId,
      })
      .from(ledgerEntries)
      .innerJoin(accounts, eq(accounts.id, ledgerEntries.accountId))
      .where(eq(ledgerEntries.transactionId, transaction.id));

    return {
      publicId: transaction.publicId,
      type: transaction.type,
      metadata: transaction.metadata ?? null,
      entries: entryRows.map((row) => ({
        publicId: row.publicId,
        transactionPublicId: transaction.publicId,
        accountPublicId: row.accountPublicId,
        amount: row.amount,
        balanceAfter: row.balanceAfter,
        createdAt: row.createdAt,
      })),
      createdAt: transaction.createdAt,
    };
  }

  async findRecentForAccount(
    accountPublicId: string,
    limit: number,
    tx?: TransactionContext,
  ): Promise<AccountMovement[]> {
    const rows = await this.conn(tx)
      .select({
        transactionPublicId: transactions.publicId,
        type: transactions.type,
        metadata: transactions.metadata,
        amount: ledgerEntries.amount,
        balanceAfter: ledgerEntries.balanceAfter,
        createdAt: transactions.createdAt,
      })
      .from(ledgerEntries)
      .innerJoin(accounts, eq(accounts.id, ledgerEntries.accountId))
      .innerJoin(transactions, eq(transactions.id, ledgerEntries.transactionId))
      .where(eq(accounts.publicId, accountPublicId))
      .orderBy(desc(ledgerEntries.id))
      .limit(limit);

    return rows.map((row) => ({
      transactionPublicId: row.transactionPublicId,
      type: row.type,
      metadata: row.metadata ?? null,
      amount: row.amount,
      balanceAfter: row.balanceAfter,
      createdAt: row.createdAt,
    }));
  }

  private conn(tx?: TransactionContext): Database | DatabaseTransaction {
    return tx ? toDatabaseTransaction(tx) : this.db;
  }
}
