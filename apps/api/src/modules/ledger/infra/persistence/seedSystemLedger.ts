import { eq } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import {
  type Database,
  toDatabaseTransaction,
} from '@/shared/infra/database/database.js';
import { accounts, ledgerEntries } from '@/shared/infra/database/schema.js';
import {
  AccountType,
  SYSTEM_ACCOUNT_OPENING_CENTS,
} from '@/modules/ledger/domain/accountType.js';
import { SIMULATED_FAILURE_ACCOUNT_NUMBER } from '@/modules/ledger/domain/simulatedFailureAccount.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { DrizzleAccountRepository } from './drizzleAccountRepository.js';
import { DrizzleLedgerRepository } from './drizzleLedgerRepository.js';

/**
 * Ensures the system accounts exist and EXTERNAL_CASH holds R$ 3.000.000
 * through a balanced opening against SYSTEM_EQUITY. Also opens the
 * FAILURE_SIMULATION account `99999999-9`, used to demonstrate a reversal by
 * inconsistency. Safe to run more than once: a second call does not mint
 * another opening or account.
 */
export const seedSystemLedger = async (db: Database): Promise<void> => {
  const accountRepo = new DrizzleAccountRepository(db);
  const ledger = new DrizzleLedgerRepository(db);

  await db.transaction(async (tx) => {
    const ctx = tx as unknown as TransactionContext;
    const cash = await accountRepo.openSystemAccount(
      AccountType.EXTERNAL_CASH,
      ctx,
    );
    const equity = await accountRepo.openSystemAccount(
      AccountType.SYSTEM_EQUITY,
      ctx,
    );

    await accountRepo.openSystemAccount(AccountType.FAILURE_SIMULATION, ctx, {
      accountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
    });

    await accountRepo.lockByPublicIds([cash.publicId, equity.publicId], ctx);

    const existing = await toDatabaseTransaction(ctx)
      .select({ id: ledgerEntries.id })
      .from(ledgerEntries)
      .innerJoin(accounts, eq(accounts.id, ledgerEntries.accountId))
      .where(eq(accounts.type, AccountType.EXTERNAL_CASH))
      .limit(1);

    if (existing[0]) {
      return;
    }

    await ledger.post(
      {
        type: TransactionType.OPENING,
        metadata: { source: 'system_seed' },
        postings: [
          {
            accountPublicId: cash.publicId,
            amount: SYSTEM_ACCOUNT_OPENING_CENTS,
          },
          {
            accountPublicId: equity.publicId,
            amount: -SYSTEM_ACCOUNT_OPENING_CENTS,
          },
        ],
      },
      ctx,
    );
  });
};
