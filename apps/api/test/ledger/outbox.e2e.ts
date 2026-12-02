import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import {
  DEFAULT_OUTBOX_CONFIG,
  OUTBOX_CONFIG,
  type OutboxConfig,
} from '@/modules/ledger/infra/outbox/outboxConfig.js';
import { OutboxWorker } from '@/modules/ledger/infra/outbox/outboxWorker.js';
import { SETTLEMENT_CONFIG } from '@/modules/ledger/infra/settlement/settlementConfig.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';
const FAILURE_ACCOUNT = '99999999-9';

type AppOptions = Partial<OutboxConfig> & { delayMs?: number };

/** Each call is a separate "process": its own Nest app, pool and worker. */
const startApp = async (
  options: AppOptions = {},
): Promise<INestApplication<App>> => {
  const { delayMs = 0, ...outbox } = options;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OUTBOX_CONFIG)
    .useValue({
      ...DEFAULT_OUTBOX_CONFIG,
      pollIntervalMs: 20,
      retryBaseMs: 0,
      ...outbox,
    })
    .overrideProvider(SETTLEMENT_CONFIG)
    .useValue({ delayMs })
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  await app.init();
  return app;
};

const waitFor = async (
  check: () => Promise<boolean>,
  timeoutMs = 5_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out waiting for the outbox');
};

describe('transactional outbox for deferred settlement (e2e)', () => {
  let db: pg.Client;
  const apps: INestApplication<App>[] = [];

  const start = async (options?: AppOptions) => {
    const app = await startApp(options);
    apps.push(app);
    return app;
  };

  const stop = async (app: INestApplication<App>) => {
    apps.splice(apps.indexOf(app), 1);
    await app.close();
  };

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

  afterEach(async () => {
    for (const app of apps.splice(0)) {
      await app.close();
    }
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const signUpWithBalance = async (
    app: INestApplication<App>,
    amount: number,
  ): Promise<string> => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'Hállan Costa', email: 'hallan@example.com', password })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'hallan@example.com', password })
      .expect(200);
    const token = login.body.accessToken as string;
    await request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set(auth(token))
      .set('Idempotency-Key', 'dep-1')
      .send({ amount, method: 'Pix' })
      .expect(201);
    return token;
  };

  const transferToFailureAccount = (
    app: INestApplication<App>,
    token: string,
    amount: number,
    key: string,
  ) =>
    request(app.getHttpServer())
      .post('/accounts/me/transfers')
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send({ destinationAccountNumber: FAILURE_ACCOUNT, amount })
      .expect(201);

  const countReversals = async (transferId?: string): Promise<number> => {
    const result = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM transactions AS reversal
         JOIN transactions AS original ON original.id = reversal.reversal_of
        WHERE reversal.type = 'REVERSAL'
          AND ($1::text IS NULL OR original.public_id = $1)`,
      [transferId ?? null],
    );
    return result.rows[0]!.total;
  };

  const outboxRows = async () =>
    (
      await db.query<{
        status: string;
        attempts: number;
        last_error: string | null;
      }>(`SELECT status, attempts, last_error FROM outbox_events ORDER BY id`)
    ).rows;

  it('writes settlement.requested in the transfer transaction, due after the settlement delay', async () => {
    const app = await start({ enabled: false, delayMs: 4_000 });
    const token = await signUpWithBalance(app, 10_000);

    const transfer = await transferToFailureAccount(app, token, 2_500, 'trf-1');
    expect(transfer.body.status).toBe('PENDING_SETTLEMENT');

    const rows = await db.query(
      `SELECT outbox.type, outbox.status, outbox.attempts, outbox.payload,
              extract(epoch FROM outbox.available_at - transfer.created_at) AS delay_seconds
         FROM outbox_events AS outbox
         JOIN transactions AS transfer
           ON transfer.public_id = outbox.payload->>'transactionPublicId'`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      type: 'settlement.requested',
      status: 'PENDING',
      attempts: 0,
      payload: {
        transactionPublicId: transfer.body.id,
        destinationAccountNumber: FAILURE_ACCOUNT,
      },
    });
    expect(Number(rows.rows[0].delay_seconds)).toBeCloseTo(4, 0);

    // A rejected transfer rolls back with no outbox row.
    await request(app.getHttpServer())
      .post('/accounts/me/transfers')
      .set(auth(token))
      .set('Idempotency-Key', 'trf-too-much')
      .send({ destinationAccountNumber: FAILURE_ACCOUNT, amount: 1_000_000 })
      .expect(422);
    expect(await outboxRows()).toHaveLength(1);
  });

  it('reverses after a restart between the transfer and the settlement, without a replay', async () => {
    // "Process" 1 commits the transfer and dies before settling it.
    const crashed = await start({ enabled: false });
    const token = await signUpWithBalance(crashed, 10_000);
    const transfer = await transferToFailureAccount(crashed, token, 2_500, 'trf-crash');
    expect(transfer.body.status).toBe('PENDING_SETTLEMENT');
    await stop(crashed);

    expect(await countReversals(transfer.body.id)).toBe(0);
    expect(await outboxRows()).toEqual([
      { status: 'PENDING', attempts: 0, last_error: null },
    ]);

    // "Process" 2 starts; its worker picks the committed row up by itself.
    const restarted = await start();
    // The reversal commits in its own UnitOfWork before the outbox row is
    // marked PROCESSED, so wait for both (and the restored balance).
    await waitFor(async () => {
      if ((await countReversals(transfer.body.id)) !== 1) {
        return false;
      }
      const rows = await outboxRows();
      if (rows[0]?.status !== 'PROCESSED') {
        return false;
      }
      const account = await request(restarted.getHttpServer())
        .get('/accounts/me')
        .set(auth(token))
        .expect(200);
      return account.body.balance === 10_000;
    });

    expect(await outboxRows()).toEqual([
      { status: 'PROCESSED', attempts: 0, last_error: null },
    ]);
    const account = await request(restarted.getHttpServer())
      .get('/accounts/me')
      .set(auth(token))
      .expect(200);
    expect(account.body.balance).toBe(10_000);
  });

  it('never posts a duplicate reversal when two workers poll at the same time', async () => {
    const api = await start({ enabled: false });
    const token = await signUpWithBalance(api, 10_000);
    const transferIds: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      const transfer = await transferToFailureAccount(api, token, 1_000, `trf-${index}`);
      transferIds.push(transfer.body.id as string);
    }

    // Two more "processes", polled by hand so they race on the same rows.
    const first = (await start({ enabled: false, batchSize: 2 })).get(OutboxWorker);
    const second = (await start({ enabled: false, batchSize: 2 })).get(OutboxWorker);
    let claimed = 0;
    while (claimed < transferIds.length) {
      const [fromFirst, fromSecond] = await Promise.all([
        first.pollOnce(),
        second.pollOnce(),
      ]);
      if (fromFirst + fromSecond === 0) {
        break;
      }
      claimed += fromFirst + fromSecond;
    }

    expect(claimed).toBe(transferIds.length);
    expect(await countReversals()).toBe(transferIds.length);
    for (const transferId of transferIds) {
      expect(await countReversals(transferId)).toBe(1);
    }
    expect((await outboxRows()).map((row) => row.status)).toEqual(
      transferIds.map(() => 'PROCESSED'),
    );
  });

  it('does not post a second reversal when a processed row is handled again', async () => {
    const api = await start({ enabled: false });
    const worker = api.get(OutboxWorker);
    const token = await signUpWithBalance(api, 10_000);
    const transfer = await transferToFailureAccount(api, token, 2_500, 'trf-twice');

    await worker.pollOnce();
    expect(await countReversals(transfer.body.id)).toBe(1);

    // As if the worker died after the reversal but before marking the row.
    await db.query(`UPDATE outbox_events SET status = 'PENDING', processed_at = NULL`);
    await worker.pollOnce();

    expect(await countReversals(transfer.body.id)).toBe(1);
    expect(await outboxRows()).toEqual([
      { status: 'PROCESSED', attempts: 0, last_error: null },
    ]);
  });

  it('retries a failing row and marks it dead after max attempts', async () => {
    const api = await start({ enabled: false, maxAttempts: 2 });
    const worker = api.get(OutboxWorker);
    // Points to a transfer that does not exist, so the reversal keeps failing.
    await db.query(
      `INSERT INTO outbox_events (type, payload)
       VALUES ('settlement.requested', $1::jsonb)`,
      [
        JSON.stringify({
          transactionPublicId: 'txn_00000000-0000-7000-8000-000000000000',
          destinationAccountNumber: FAILURE_ACCOUNT,
        }),
      ],
    );

    await worker.pollOnce();
    expect(await outboxRows()).toEqual([
      { status: 'PENDING', attempts: 1, last_error: expect.any(String) },
    ]);

    await worker.pollOnce();
    expect(await outboxRows()).toEqual([
      { status: 'DEAD', attempts: 2, last_error: expect.any(String) },
    ]);
    expect(await countReversals()).toBe(0);
  });

  it('exposes outbox metrics', async () => {
    const api = await start({ enabled: false });
    const worker = api.get(OutboxWorker);
    const token = await signUpWithBalance(api, 10_000);
    await transferToFailureAccount(api, token, 1_000, 'trf-metrics');
    await worker.pollOnce();

    const metrics = await request(api.getHttpServer()).get('/metrics').expect(200);
    expect(metrics.text).toMatch(
      /outbox_events_processed_total\{type="settlement.requested",outcome="reversed"\} 1/,
    );
    expect(metrics.text).toMatch(/outbox_events_pending 0/);
  });
});
