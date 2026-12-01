import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { reclassifyUserReversals } from '@/modules/ledger/infra/persistence/reclassifyUserReversals.js';
import { seedSystemLedger } from '@/modules/ledger/infra/persistence/seedSystemLedger.js';
import * as schema from './schema.js';

/** `apps/api/drizzle`, resolved from the package cwd (`nest start`, Vitest, Docker). */
export const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

/**
 * Applies pending SQL migrations, reclassifies legacy user reversals as
 * refunds, and then runs the idempotent system-account seed.
 * Both the Compose `migrate` service and the e2e global setup go through here,
 * so running it twice never mints a second opening balance.
 */
export const runMigrations = async (databaseUrl: string): Promise<void> => {
  const db = drizzle({ connection: databaseUrl, schema });
  try {
    await migrate(db, { migrationsFolder });
    await reclassifyUserReversals(db);
    await seedSystemLedger(db);
  } finally {
    await db.$client.end();
  }
};
