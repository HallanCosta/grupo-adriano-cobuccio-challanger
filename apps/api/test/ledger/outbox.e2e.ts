import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import {
  DEFAULT_OUTBOX_CONFIG,
  OUTBOX_CONFIG,
} from '@/modules/ledger/infra/outbox/outboxConfig.js';
import { OutboxWorker } from '@/modules/ledger/infra/outbox/outboxWorker.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const FAILURE_ACCOUNT = '99999999-9';

describe('outbox worker (e2e)', () => {
  let db: pg.Client;
  let app: INestApplication<App>;
  let worker: OutboxWorker;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();

    // The worker is polled by hand so the test controls every attempt.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OUTBOX_CONFIG)
      .useValue({
        ...DEFAULT_OUTBOX_CONFIG,
        enabled: false,
        maxAttempts: 2,
        retryBaseMs: 0,
      })
      .compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    await app.init();
    worker = app.get(OutboxWorker);
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  beforeEach(async () => {
    await resetDatabase(db);
  });

  const outboxRows = async () =>
    (
      await db.query<{
        status: string;
        attempts: number;
        last_error: string | null;
      }>(`SELECT status, attempts, last_error FROM outbox_events ORDER BY id`)
    ).rows;

  const insertSettlementRequested = (transactionPublicId: string) =>
    db.query(
      `INSERT INTO outbox_events (type, payload) VALUES ('settlement.requested', $1::jsonb)`,
      [
        JSON.stringify({
          transactionPublicId,
          destinationAccountNumber: FAILURE_ACCOUNT,
        }),
      ],
    );

  it('retries a failing row and marks it dead after max attempts', async () => {
    // Points to a transfer that does not exist, so the reversal keeps failing.
    await insertSettlementRequested('txn_00000000-0000-7000-8000-000000000000');

    await worker.pollOnce();
    expect(await outboxRows()).toEqual([
      { status: 'PENDING', attempts: 1, last_error: expect.any(String) },
    ]);

    await worker.pollOnce();
    expect(await outboxRows()).toEqual([
      { status: 'DEAD', attempts: 2, last_error: expect.any(String) },
    ]);
  });

  it('marks a row with an unknown type dead without retrying', async () => {
    await db.query(
      `INSERT INTO outbox_events (type, payload) VALUES ('something.else', '{}'::jsonb)`,
    );

    await expect(worker.pollOnce()).resolves.toBe(1);

    expect(await outboxRows()).toEqual([
      { status: 'DEAD', attempts: 1, last_error: expect.any(String) },
    ]);
  });

  it('skips rows that are not due yet', async () => {
    await db.query(
      `INSERT INTO outbox_events (type, payload, available_at)
       VALUES ('settlement.requested', '{}'::jsonb, now() + interval '1 hour')`,
    );

    await expect(worker.pollOnce()).resolves.toBe(0);

    expect(await outboxRows()).toEqual([
      { status: 'PENDING', attempts: 0, last_error: null },
    ]);
  });
});
