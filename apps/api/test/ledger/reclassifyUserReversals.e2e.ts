import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { reclassifyUserReversals } from '@/modules/ledger/infra/persistence/reclassifyUserReversals.js';
import * as schema from '@/shared/infra/database/schema.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

describe('reclassifyUserReversals (e2e)', () => {
  let db: pg.Client;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
  });

  afterAll(async () => {
    await db.end();
  });

  beforeEach(async () => {
    await resetDatabase(db);
  });

  const insertTransaction = async (
    publicId: string,
    type: string,
    metadata: Record<string, unknown> | null,
    originalPublicId?: string,
  ) => {
    await db.query(
      `INSERT INTO transactions (public_id, type, metadata, reversal_of)
       VALUES ($1, $2::transaction_type, $3,
               (SELECT id FROM transactions WHERE public_id = $4))`,
      [publicId, type, metadata, originalPublicId ?? null],
    );
  };

  const typeOf = async (publicId: string): Promise<string> => {
    const { rows } = await db.query<{ type: string }>(
      'SELECT type::text AS type FROM transactions WHERE public_id = $1',
      [publicId],
    );
    return rows[0]?.type ?? '';
  };

  it('turns user reversals into refunds and keeps system reversals', async () => {
    await insertTransaction('txn_orig_a', 'DEPOSIT', null);
    await insertTransaction('txn_orig_b', 'DEPOSIT', null);
    await insertTransaction('txn_orig_c', 'TRANSFER', null);
    await insertTransaction('txn_orig_d', 'TRANSFER', null);
    // Before REFUND existed, user Devoluções were REVERSAL, with or without metadata.
    await insertTransaction('txn_legacy_bare', 'REVERSAL', null, 'txn_orig_a');
    await insertTransaction(
      'txn_legacy_user',
      'REVERSAL',
      { reason: 'user_request', initiatedBy: 'user' },
      'txn_orig_b',
    );
    await insertTransaction(
      'txn_system',
      'REVERSAL',
      { reason: 'inconsistency', initiatedBy: 'system' },
      'txn_orig_c',
    );
    await insertTransaction('txn_new_refund', 'REFUND', null, 'txn_orig_d');

    const connection = drizzle(db, { schema });
    expect(await reclassifyUserReversals(connection)).toBe(2);

    expect(await typeOf('txn_legacy_bare')).toBe('REFUND');
    expect(await typeOf('txn_legacy_user')).toBe('REFUND');
    expect(await typeOf('txn_system')).toBe('REVERSAL');
    expect(await typeOf('txn_new_refund')).toBe('REFUND');
    expect(await reclassifyUserReversals(connection)).toBe(0);
  });
});
