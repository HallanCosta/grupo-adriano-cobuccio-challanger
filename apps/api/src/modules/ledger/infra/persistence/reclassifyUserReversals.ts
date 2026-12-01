import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '@/shared/infra/database/database.js';
import { transactions } from '@/shared/infra/database/schema.js';

/**
 * Before REFUND existed, every user "Devolução" was stored as REVERSAL. The
 * only REVERSAL rows the system posts itself carry `initiatedBy = 'system'`
 * in their metadata, so every other REVERSAL is a user refund and is
 * reclassified. Only the transaction label changes: ledger entries (the
 * immutable part) and the `reversal_of` link are untouched. Idempotent, so it
 * runs after every migration pass, and a no-op on a fresh database.
 * It cannot live in the 0008 migration: PostgreSQL does not allow a new enum
 * value to be used in the transaction that added it.
 */
export const reclassifyUserReversals = async (
  db: Database,
): Promise<number> => {
  const updated = await db
    .update(transactions)
    .set({ type: 'REFUND' })
    .where(
      and(
        eq(transactions.type, 'REVERSAL'),
        sql`coalesce(${transactions.metadata}->>'initiatedBy', 'user') <> 'system'`,
      ),
    )
    .returning({ id: transactions.id });
  return updated.length;
};
