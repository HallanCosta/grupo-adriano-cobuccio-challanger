import { Injectable } from '@nestjs/common';
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import { toDatabaseTransaction } from '@/shared/infra/database/database.js';
import {
  accounts,
  ledgerEntries,
  transactions,
} from '@/shared/infra/database/schema.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import type { LedgerEntry } from '@/modules/ledger/domain/ledgerEntry.js';
import {
  LedgerRepository,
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
}
