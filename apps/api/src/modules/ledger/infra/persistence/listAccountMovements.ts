import { and, desc, eq, lt, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type {
  AccountMovementCursor,
  AccountMovementPage,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type {
  Database,
  DatabaseTransaction,
} from '@/shared/infra/database/database.js';
import {
  accounts,
  ledgerEntries,
  transactions,
} from '@/shared/infra/database/schema.js';

const originalTransactions = alias(transactions, 'original_transactions');
/** The REFUND or REVERSAL that compensates a movement's transaction, if any. */
const compensationTransactions = alias(
  transactions,
  'compensation_transactions',
);

export const listAccountMovements = async (
  conn: Database | DatabaseTransaction,
  accountPublicId: string,
  options: { limit: number; cursor?: AccountMovementCursor },
): Promise<AccountMovementPage> => {
  const afterCursor = options.cursor
    ? or(
        lt(ledgerEntries.createdAt, options.cursor.createdAt),
        and(
          eq(ledgerEntries.createdAt, options.cursor.createdAt),
          lt(ledgerEntries.id, options.cursor.entryId),
        ),
      )
    : undefined;

  const rows = await conn
    .select({
      entryId: ledgerEntries.id,
      transactionPublicId: transactions.publicId,
      type: transactions.type,
      metadata: transactions.metadata,
      amount: ledgerEntries.amount,
      balanceAfter: ledgerEntries.balanceAfter,
      createdAt: ledgerEntries.createdAt,
      reversalOf: originalTransactions.publicId,
      compensationType: compensationTransactions.type,
    })
    .from(ledgerEntries)
    .innerJoin(accounts, eq(accounts.id, ledgerEntries.accountId))
    .innerJoin(transactions, eq(transactions.id, ledgerEntries.transactionId))
    .leftJoin(
      originalTransactions,
      eq(originalTransactions.id, transactions.reversalOf),
    )
    .leftJoin(
      compensationTransactions,
      eq(compensationTransactions.reversalOf, transactions.id),
    )
    .where(
      afterCursor
        ? and(eq(accounts.publicId, accountPublicId), afterCursor)
        : eq(accounts.publicId, accountPublicId),
    )
    .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
    .limit(options.limit + 1);

  const hasMore = rows.length > options.limit;
  const page = hasMore ? rows.slice(0, options.limit) : rows;
  const last = page[page.length - 1];

  return {
    movements: page.map((row) => ({
      transactionPublicId: row.transactionPublicId,
      type: row.type,
      metadata: row.metadata ?? null,
      amount: row.amount,
      balanceAfter: row.balanceAfter,
      createdAt: row.createdAt,
      reversalOf: row.reversalOf ?? null,
      refunded: row.compensationType === 'REFUND',
      reversed: row.compensationType === 'REVERSAL',
    })),
    nextCursor:
      hasMore && last
        ? { createdAt: last.createdAt, entryId: last.entryId }
        : null,
  };
}
