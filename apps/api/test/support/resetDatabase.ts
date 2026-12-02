import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { seedSystemLedger } from '@/modules/ledger/infra/persistence/seedSystemLedger.js';
import * as schema from '@/shared/infra/database/schema.js';

type Queryable = pg.Client | pg.Pool;

/**
 * Wipes users and ledger data, then re-seeds the system account.
 * TRUNCATE bypasses the immutability triggers on `ledger_entries`.
 */
export const resetDatabase = async (connection: Queryable): Promise<void> => {
  await connection.query(
    'TRUNCATE outbox_events, idempotency_keys, ledger_entries, transactions, accounts, users RESTART IDENTITY CASCADE',
  );
  await seedSystemLedger(drizzle(connection, { schema }));
};
