import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import { publicIdPattern, PublicIdPrefix } from '@/modules/ledger/domain/publicId.js';
import {
  checkDigitFor,
  isValidAccountNumber,
} from '@/modules/ledger/domain/accountNumber.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';

const unusedAccountNumber = `19999999-${checkDigitFor('19999999')}`;

describe('transfers (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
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

  const registerAndSignIn = async (
    name: string,
    email: string,
  ): Promise<{ token: string; userId: string; accountNumber: string }> => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name, email, password })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const token = login.body.accessToken as string;
    const account = await request(app.getHttpServer())
      .get('/accounts/me')
      .set({ Authorization: `Bearer ${token}` })
      .expect(200);
    expect(isValidAccountNumber(account.body.accountNumber)).toBe(true);
    return {
      token,
      userId: login.body.user.id as string,
      accountNumber: account.body.accountNumber as string,
    };
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const deposit = (token: string, amount: number, key: string) =>
    request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send({ amount, method: 'Pix' });

  const lookup = (token: string, accountNumber: string) =>
    request(app.getHttpServer())
      .get('/accounts/lookup')
      .query({ accountNumber })
      .set(auth(token));

  const transfer = (
    token: string,
    body: object,
    idempotencyKey: string,
  ) =>
    request(app.getHttpServer())
      .post('/accounts/me/transfers')
      .set(auth(token))
      .set('Idempotency-Key', idempotencyKey)
      .send(body);

  const getAccount = (token: string) =>
    request(app.getHttpServer()).get('/accounts/me').set(auth(token));

  it('looks up a recipient by account number and returns a display name', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );

    const response = await lookup(sender.token, recipient.accountNumber).expect(
      200,
    );

    expect(response.body).toEqual({
      accountNumber: recipient.accountNumber,
      displayName: 'Maria Silva',
    });
  });

  it('rejects a lookup of the sender account, an unknown number, and a bad check digit', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');

    const self = await lookup(sender.token, sender.accountNumber).expect(422);
    expect(self.body.code).toBe('SELF_TRANSFER');

    const unknown = await lookup(sender.token, unusedAccountNumber).expect(404);
    expect(unknown.body.code).toBe('ACCOUNT_NOT_FOUND');

    const invalid = await lookup(sender.token, '10000000-0').expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
  });

  it('transfers cents between two user accounts and lists the movement on both sides', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    await deposit(sender.token, 10_000, 'dep-1').expect(201);

    const response = await transfer(
      sender.token,
      { destinationAccountNumber: recipient.accountNumber, amount: 2_500 },
      'trf-1',
    ).expect(201);

    expect(response.body).toEqual({
      id: expect.stringMatching(publicIdPattern(PublicIdPrefix.transaction)),
      type: 'TRANSFER',
      status: 'COMPLETED',
      amount: 2_500,
      destinationAccountNumber: recipient.accountNumber,
      destinationDisplayName: 'Maria Silva',
      balanceAfter: 7_500,
      entryId: expect.stringMatching(
        publicIdPattern(PublicIdPrefix.ledgerEntry),
      ),
      createdAt: expect.any(String),
    });

    const senderAccount = await getAccount(sender.token).expect(200);
    expect(senderAccount.body.balance).toBe(7_500);
    expect(senderAccount.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: response.body.id,
        type: 'TRANSFER',
        amount: -2_500,
        balanceAfter: 7_500,
        counterpartyName: 'Maria Silva',
        counterpartyAccountNumber: recipient.accountNumber,
      }),
    );

    const recipientAccount = await getAccount(recipient.token).expect(200);
    expect(recipientAccount.body.balance).toBe(2_500);
    expect(recipientAccount.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: response.body.id,
        type: 'TRANSFER',
        amount: 2_500,
        balanceAfter: 2_500,
        counterpartyName: 'Hállan Costa',
        counterpartyAccountNumber: sender.accountNumber,
      }),
    );

    const entries = await db.query<{
      amount: string;
      balance_after: string;
    }>(
      `SELECT ledger.amount::text AS amount,
              ledger.balance_after::text AS balance_after
         FROM ledger_entries AS ledger
         INNER JOIN transactions AS txn
           ON txn.id = ledger.transaction_id
        WHERE txn.public_id = $1
        ORDER BY ledger.amount`,
      [response.body.id],
    );
    expect(entries.rows).toEqual([
      { amount: '-2500', balance_after: '7500' },
      { amount: '2500', balance_after: '2500' },
    ]);
  });

  it('replays the same Idempotency-Key and rejects a conflicting payload', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    await deposit(sender.token, 10_000, 'dep-1').expect(201);
    const body = {
      destinationAccountNumber: recipient.accountNumber,
      amount: 2_500,
    };

    const first = await transfer(sender.token, body, 'trf-same').expect(201);
    const second = await transfer(sender.token, body, 'trf-same').expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect((await getAccount(sender.token)).body.balance).toBe(7_500);

    const conflict = await transfer(
      sender.token,
      { ...body, amount: 1_000 },
      'trf-same',
    ).expect(409);
    expect(conflict.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
    expect((await getAccount(sender.token)).body.balance).toBe(7_500);
  });

  it('rejects a self-transfer, an unknown account and an insufficient balance', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    await deposit(sender.token, 1_000, 'dep-1').expect(201);

    const self = await transfer(
      sender.token,
      { destinationAccountNumber: sender.accountNumber, amount: 100 },
      'trf-self',
    ).expect(422);
    expect(self.body.code).toBe('SELF_TRANSFER');

    const unknown = await transfer(
      sender.token,
      { destinationAccountNumber: unusedAccountNumber, amount: 100 },
      'trf-unknown',
    ).expect(404);
    expect(unknown.body.code).toBe('ACCOUNT_NOT_FOUND');

    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    const short = await transfer(
      sender.token,
      { destinationAccountNumber: recipient.accountNumber, amount: 1_001 },
      'trf-short',
    ).expect(422);
    expect(short.body.code).toBe('INSUFFICIENT_FUNDS');
    expect((await getAccount(sender.token)).body.balance).toBe(1_000);
    expect((await getAccount(recipient.token)).body.balance).toBe(0);
  });

  it('keeps balances consistent when two concurrent transfers compete for the same funds', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    await deposit(sender.token, 10_000, 'dep-1').expect(201);

    const results = await Promise.all([
      transfer(
        sender.token,
        { destinationAccountNumber: recipient.accountNumber, amount: 8_000 },
        'trf-a',
      ),
      transfer(
        sender.token,
        { destinationAccountNumber: recipient.accountNumber, amount: 8_000 },
        'trf-b',
      ),
    ]);

    const statuses = results.map((result) => result.status).sort((left, right) => left - right);
    expect(statuses).toEqual([201, 422]);
    const failed = results.find((result) => result.status === 422);
    expect(failed?.body.code).toBe('INSUFFICIENT_FUNDS');

    const senderBalance = (await getAccount(sender.token)).body.balance;
    const recipientBalance = (await getAccount(recipient.token)).body.balance;
    expect(senderBalance + recipientBalance).toBe(10_000);
    expect(senderBalance).toBe(2_000);
    expect(recipientBalance).toBe(8_000);
  });

  it('completes opposite concurrent transfers without deadlocking', async () => {
    const hallan = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const maria = await registerAndSignIn('Maria Silva', 'maria@example.com');
    await deposit(hallan.token, 5_000, 'dep-h').expect(201);
    await deposit(maria.token, 5_000, 'dep-m').expect(201);

    const results = await Promise.all([
      transfer(
        hallan.token,
        { destinationAccountNumber: maria.accountNumber, amount: 1_000 },
        'trf-h',
      ),
      transfer(
        maria.token,
        { destinationAccountNumber: hallan.accountNumber, amount: 2_000 },
        'trf-m',
      ),
    ]);

    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect((await getAccount(hallan.token)).body.balance).toBe(6_000);
    expect((await getAccount(maria.token)).body.balance).toBe(4_000);
  });
});
