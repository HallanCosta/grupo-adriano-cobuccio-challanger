import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import { SETTLEMENT_CONFIG } from '@/modules/ledger/infra/settlement/settlementConfig.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';
const FAILURE_ACCOUNT = '99999999-9';

describe('automatic reversal on simulated inconsistency (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();

    // A long settlement delay keeps the pending phase observable no matter
    // how long setup takes; waitForReversal then makes the outbox row due.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SETTLEMENT_CONFIG)
      .useValue({ delayMs: 30_000 })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  beforeEach(async () => {
    await resetDatabase(db);
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const signUpWithBalance = async (amount: number): Promise<string> => {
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

  const transferToFailureAccount = (token: string, amount: number, key: string) =>
    request(app.getHttpServer())
      .post('/accounts/me/transfers')
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send({ destinationAccountNumber: FAILURE_ACCOUNT, amount });


  /** Lets the worker pick up PENDING settlement rows immediately. */
  const makeOutboxDue = async () => {
    await db.query(
      `UPDATE outbox_events SET available_at = now() WHERE status = 'PENDING'`,
    );
  };

  const waitForReversal = async (
    token: string,
    transferId: string,
    expectedBalance = 10_000,
    timeoutMs = 5_000,
  ) => {
    await makeOutboxDue();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const account = await request(app.getHttpServer())
        .get('/accounts/me')
        .set(auth(token))
        .expect(200);
      const transfer = account.body.transactions.find(
        (item: { id: string }) => item.id === transferId,
      );
      const reversal = account.body.transactions.find(
        (item: { reversalOf?: string }) => item.reversalOf === transferId,
      );
      // GetAccount reads balance and movements in parallel, so the reversal
      // can appear a moment before the restored balance.
      if (
        transfer?.reversed &&
        reversal &&
        account.body.balance === expectedBalance
      ) {
        return { account, transfer, reversal };
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('Timed out waiting for the system reversal');
  };

  it('seeds the FAILURE_SIMULATION account 99999999-9 once', async () => {
    const result = await db.query(
      `SELECT type, user_id FROM accounts WHERE account_number = $1`,
      [FAILURE_ACCOUNT],
    );
    expect(result.rows).toEqual([{ type: 'FAILURE_SIMULATION', user_id: null }]);
  });

  it('looks up 99999999-9 as the test account', async () => {
    const token = await signUpWithBalance(10_000);

    const response = await request(app.getHttpServer())
      .get('/accounts/lookup')
      .query({ accountNumber: FAILURE_ACCOUNT })
      .set(auth(token))
      .expect(200);

    expect(response.body).toEqual({
      accountNumber: FAILURE_ACCOUNT,
      displayName: 'Conta de teste (falha simulada)',
    });
  });

  it('debits the sender, then reverses the transfer and restores the balance', async () => {
    const token = await signUpWithBalance(10_000);

    const response = await transferToFailureAccount(token, 2_500, 'trf-fail')
      .expect(201);

    expect(response.body).toMatchObject({
      type: 'TRANSFER',
      status: 'PENDING_SETTLEMENT',
      amount: 2_500,
      destinationAccountNumber: FAILURE_ACCOUNT,
      destinationDisplayName: 'Conta de teste (falha simulada)',
      balanceAfter: 7_500,
    });
    expect(response.body.reversal).toBeUndefined();

    // The settlement request was committed with the transfer (outbox).
    const outbox = await db.query(
      `SELECT type, status, payload FROM outbox_events`,
    );
    expect(outbox.rows).toEqual([
      {
        type: 'settlement.requested',
        status: 'PENDING',
        payload: {
          transactionPublicId: response.body.id,
          destinationAccountNumber: FAILURE_ACCOUNT,
        },
      },
    ]);

    const pending = await request(app.getHttpServer())
      .get('/accounts/me')
      .set(auth(token))
      .expect(200);
    const pendingTransfer = pending.body.transactions.find(
      (item: { id: string }) => item.id === response.body.id,
    );
    expect(pendingTransfer).toMatchObject({
      id: response.body.id,
      type: 'TRANSFER',
      amount: -2_500,
      balanceAfter: 7_500,
      refundable: false,
      counterpartyName: 'Conta de teste (falha simulada)',
    });
    expect(pending.body.balance).toBe(7_500);
    expect(pendingTransfer.pendingSettlement).toBe(true);
    expect(pendingTransfer.reversed).toBe(false);

    const { account, transfer, reversal } = await waitForReversal(
      token,
      response.body.id,
    );
    expect(account.body.balance).toBe(10_000);
    expect(reversal).toMatchObject({
      type: 'REVERSAL',
      amount: 2_500,
      balanceAfter: 10_000,
      originalType: 'TRANSFER',
      reversalOf: response.body.id,
      counterpartyName: 'Conta de teste (falha simulada)',
      refundable: false,
    });
    expect(transfer).toMatchObject({
      id: response.body.id,
      type: 'TRANSFER',
      amount: -2_500,
      balanceAfter: 7_500,
      reversed: true,
      refunded: false,
      refundable: false,
    });
    expect(transfer.pendingSettlement).toBeUndefined();

    const processed = await db.query(
      `SELECT status, attempts, processed_at IS NOT NULL AS done FROM outbox_events`,
    );
    expect(processed.rows).toEqual([
      { status: 'PROCESSED', attempts: 0, done: true },
    ]);

    const metadata = await db.query(
      `SELECT reversal.metadata
         FROM transactions AS reversal
         JOIN transactions AS original ON original.id = reversal.reversal_of
        WHERE original.public_id = $1`,
      [response.body.id],
    );
    expect(metadata.rows[0].metadata).toMatchObject({
      reason: 'inconsistency',
      initiatedBy: 'system',
    });

    const suspense = await db.query(
      `SELECT entry.balance_after
         FROM ledger_entries AS entry
         JOIN accounts AS account ON account.id = entry.account_id
        WHERE account.account_number = $1
        ORDER BY entry.id DESC
        LIMIT 1`,
      [FAILURE_ACCOUNT],
    );
    expect(suspense.rows[0].balance_after).toBe('0');
  });

  it('replays the same outcome without posting a second transfer or reversal', async () => {
    const token = await signUpWithBalance(10_000);

    const first = await transferToFailureAccount(token, 2_500, 'trf-replay').expect(201);
    const pendingReplay = await transferToFailureAccount(token, 2_500, 'trf-replay').expect(201);
    expect(first.body.status).toBe('PENDING_SETTLEMENT');
    expect(pendingReplay.body.id).toBe(first.body.id);
    expect(pendingReplay.body.status).toBe('PENDING_SETTLEMENT');

    const { reversal } = await waitForReversal(token, first.body.id);
    const second = await transferToFailureAccount(token, 2_500, 'trf-replay').expect(201);

    expect(second.body.id).toBe(first.body.id);
    expect(second.body.status).toBe('REVERSED');
    expect(second.body.reversal.id).toBe(reversal.id);

    const counts = await db.query(
      `SELECT type, count(*)::int AS total FROM transactions
        WHERE type IN ('TRANSFER', 'REVERSAL') GROUP BY type ORDER BY type::text`,
    );
    expect(counts.rows).toEqual([
      { type: 'REVERSAL', total: 1 },
      { type: 'TRANSFER', total: 1 },
    ]);
  });

  it('does not let the user refund the reversed transfer or the reversal', async () => {
    const token = await signUpWithBalance(10_000);
    const transfer = await transferToFailureAccount(token, 2_500, 'trf-block').expect(201);
    const { reversal } = await waitForReversal(token, transfer.body.id);

    const reversedOriginal = await request(app.getHttpServer())
      .post(`/accounts/me/transactions/${transfer.body.id}/refund`)
      .set(auth(token))
      .set('Idempotency-Key', 'rev-original')
      .expect(409);
    expect(reversedOriginal.body.code).toBe('ALREADY_REVERSED');
    await request(app.getHttpServer())
      .post(`/accounts/me/transactions/${reversal.id}/refund`)
      .set(auth(token))
      .set('Idempotency-Key', 'rev-reversal-row')
      .expect(422);
  });

  it('still refuses a transfer to 99999999-9 above the balance', async () => {
    const token = await signUpWithBalance(1_000);

    await transferToFailureAccount(token, 1_001, 'trf-too-much').expect(422);
  });

  it('records a user Devolução as REFUND, never as REVERSAL', async () => {
    const token = await signUpWithBalance(10_000);
    const account = await request(app.getHttpServer())
      .get('/accounts/me')
      .set(auth(token))
      .expect(200);
    const depositId = account.body.transactions[0].id as string;

    await request(app.getHttpServer())
      .post(`/accounts/me/transactions/${depositId}/refund`)
      .set(auth(token))
      .set('Idempotency-Key', 'rev-deposit')
      .expect(201);

    const after = await request(app.getHttpServer())
      .get('/accounts/me')
      .set(auth(token))
      .expect(200);
    expect(after.body.transactions[0]).toMatchObject({
      type: 'REFUND',
      reversalOf: depositId,
    });
    expect(after.body.transactions[1]).toMatchObject({
      id: depositId,
      refunded: true,
      reversed: false,
    });

    const metadata = await db.query(
      `SELECT refund.type::text AS type, refund.metadata
         FROM transactions AS refund
         JOIN transactions AS original ON original.id = refund.reversal_of
        WHERE original.public_id = $1`,
      [depositId],
    );
    expect(metadata.rows[0].type).toBe('REFUND');
    expect(metadata.rows[0].metadata).toMatchObject({
      reason: 'user_request',
      initiatedBy: 'user',
    });
  });
});
