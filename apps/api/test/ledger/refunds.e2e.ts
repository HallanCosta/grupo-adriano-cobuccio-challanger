import { randomUUIDv7 } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import {
  PublicIdPrefix,
  publicIdPattern,
} from '@/modules/ledger/domain/publicId.js';
import { isValidAccountNumber } from '@/modules/ledger/domain/accountNumber.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';

describe('refunds (e2e)', () => {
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

  const transfer = (
    token: string,
    destinationAccountNumber: string,
    amount: number,
    key: string,
  ) =>
    request(app.getHttpServer())
      .post('/accounts/me/transfers')
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send({ destinationAccountNumber, amount });

  const refund = (token: string, transactionId: string, key: string) =>
    request(app.getHttpServer())
      .post(`/accounts/me/transactions/${transactionId}/refund`)
      .set(auth(token))
      .set('Idempotency-Key', key);

  const getAccount = (token: string) =>
    request(app.getHttpServer()).get('/accounts/me').set(auth(token));

  it('refunds a deposit and lists the devolução on the account', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const deposited = await deposit(user.token, 10_000, 'dep-1').expect(201);

    const response = await refund(
      user.token,
      deposited.body.id,
      'rev-dep-1',
    ).expect(201);

    expect(response.body).toEqual({
      id: expect.stringMatching(publicIdPattern(PublicIdPrefix.transaction)),
      type: 'REFUND',
      amount: 10_000,
      originalId: deposited.body.id,
      originalType: 'DEPOSIT',
      method: 'Pix',
      balanceAfter: 0,
      entryId: expect.stringMatching(
        publicIdPattern(PublicIdPrefix.ledgerEntry),
      ),
      createdAt: expect.any(String),
    });

    const account = await getAccount(user.token).expect(200);
    expect(account.body.balance).toBe(0);
    expect(account.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: response.body.id,
        type: 'REFUND',
        amount: -10_000,
        balanceAfter: 0,
        method: 'Pix',
        originalType: 'DEPOSIT',
        reversalOf: deposited.body.id,
        refunded: false,
        reversed: false,
        refundable: false,
      }),
    );
    expect(account.body.transactions[1]).toEqual(
      expect.objectContaining({
        id: deposited.body.id,
        type: 'DEPOSIT',
        amount: 10_000,
        refunded: true,
        reversed: false,
        refundable: false,
      }),
    );
  });

  it('allows a deposit refund to drive the balance negative', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    const deposited = await deposit(user.token, 10_000, 'dep-1').expect(201);
    await transfer(
      user.token,
      recipient.accountNumber,
      4_000,
      'trf-spend',
    ).expect(201);

    const response = await refund(
      user.token,
      deposited.body.id,
      'rev-neg',
    ).expect(201);

    expect(response.body.balanceAfter).toBe(-4_000);
    expect((await getAccount(user.token)).body.balance).toBe(-4_000);
  });

  it('refunds a transfer on both accounts and names the counterparties', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    await deposit(sender.token, 10_000, 'dep-1').expect(201);
    const sent = await transfer(
      sender.token,
      recipient.accountNumber,
      2_500,
      'trf-1',
    ).expect(201);

    const beforeSender = await getAccount(sender.token).expect(200);
    expect(beforeSender.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: sent.body.id,
        type: 'TRANSFER',
        refundable: false,
      }),
    );
    const beforeRecipient = await getAccount(recipient.token).expect(200);
    expect(beforeRecipient.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: sent.body.id,
        type: 'TRANSFER',
        refundable: true,
      }),
    );

    const response = await refund(
      recipient.token,
      sent.body.id,
      'rev-trf-1',
    ).expect(201);

    expect(response.body).toEqual({
      id: expect.stringMatching(publicIdPattern(PublicIdPrefix.transaction)),
      type: 'REFUND',
      amount: 2_500,
      originalId: sent.body.id,
      originalType: 'TRANSFER',
      counterpartyName: 'Hállan Costa',
      counterpartyAccountNumber: sender.accountNumber,
      balanceAfter: 0,
      entryId: expect.stringMatching(
        publicIdPattern(PublicIdPrefix.ledgerEntry),
      ),
      createdAt: expect.any(String),
    });

    const senderAccount = await getAccount(sender.token).expect(200);
    expect(senderAccount.body.balance).toBe(10_000);
    expect(senderAccount.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: response.body.id,
        type: 'REFUND',
        amount: 2_500,
        originalType: 'TRANSFER',
        reversalOf: sent.body.id,
        counterpartyName: 'Maria Silva',
        counterpartyAccountNumber: recipient.accountNumber,
        refundable: false,
      }),
    );
    expect(senderAccount.body.transactions[1]).toEqual(
      expect.objectContaining({
        id: sent.body.id,
        type: 'TRANSFER',
        refunded: true,
        reversed: false,
        refundable: false,
      }),
    );

    const recipientAccount = await getAccount(recipient.token).expect(200);
    expect(recipientAccount.body.balance).toBe(0);
    expect(recipientAccount.body.transactions[0]).toEqual(
      expect.objectContaining({
        id: response.body.id,
        type: 'REFUND',
        amount: -2_500,
        originalType: 'TRANSFER',
        reversalOf: sent.body.id,
        counterpartyName: 'Hállan Costa',
        counterpartyAccountNumber: sender.accountNumber,
        refunded: false,
        reversed: false,
        refundable: false,
      }),
    );
    expect(recipientAccount.body.transactions[1]).toEqual(
      expect.objectContaining({
        id: sent.body.id,
        type: 'TRANSFER',
        amount: 2_500,
        refunded: true,
        reversed: false,
        refundable: false,
      }),
    );
  });

  it('lets a transfer refund drive the recipient balance negative', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    const third = await registerAndSignIn('João Lima', 'joao@example.com');
    await deposit(sender.token, 10_000, 'dep-s').expect(201);
    const sent = await transfer(
      sender.token,
      recipient.accountNumber,
      2_500,
      'trf-1',
    ).expect(201);
    await transfer(
      recipient.token,
      third.accountNumber,
      2_500,
      'trf-spend',
    ).expect(201);

    const response = await refund(
      recipient.token,
      sent.body.id,
      'rev-trf-neg',
    ).expect(201);

    expect(response.body.balanceAfter).toBe(-2_500);
    expect((await getAccount(sender.token)).body.balance).toBe(10_000);
    expect((await getAccount(recipient.token)).body.balance).toBe(-2_500);
    expect((await getAccount(third.token)).body.balance).toBe(2_500);
  });

  it('replays the same Idempotency-Key and rejects a conflicting payload', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const first = await deposit(user.token, 10_000, 'dep-1').expect(201);
    const second = await deposit(user.token, 2_000, 'dep-2').expect(201);

    const initial = await refund(
      user.token,
      first.body.id,
      'rev-shared',
    ).expect(201);
    const replay = await refund(
      user.token,
      first.body.id,
      'rev-shared',
    ).expect(201);
    expect(replay.body.id).toBe(initial.body.id);
    expect((await getAccount(user.token)).body.balance).toBe(2_000);

    const conflict = await refund(
      user.token,
      second.body.id,
      'rev-shared',
    ).expect(409);
    expect(conflict.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });

  it('rejects a second refund of the same transaction', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const deposited = await deposit(user.token, 10_000, 'dep-1').expect(201);
    await refund(user.token, deposited.body.id, 'rev-1').expect(201);

    const second = await refund(
      user.token,
      deposited.body.id,
      'rev-2',
    ).expect(409);
    expect(second.body.code).toBe('ALREADY_REFUNDED');
    expect(second.body.message).toBe('Esta movimentação já foi devolvida.');
  });

  it('rejects refunding a refund', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const deposited = await deposit(user.token, 10_000, 'dep-1').expect(201);
    const refunded = await refund(
      user.token,
      deposited.body.id,
      'rev-1',
    ).expect(201);

    const response = await refund(
      user.token,
      refunded.body.id,
      'rev-of-rev',
    ).expect(422);
    expect(response.body.code).toBe('REFUND_NOT_SUPPORTED');
  });

  it('rejects a refund started by someone other than the initiator', async () => {
    const sender = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const recipient = await registerAndSignIn(
      'Maria Silva',
      'maria@example.com',
    );
    const stranger = await registerAndSignIn('João Lima', 'joao@example.com');
    const deposited = await deposit(sender.token, 10_000, 'dep-1').expect(201);
    const sent = await transfer(
      sender.token,
      recipient.accountNumber,
      2_500,
      'trf-1',
    ).expect(201);

    const bySender = await refund(
      sender.token,
      sent.body.id,
      'rev-snd',
    ).expect(422);
    expect(bySender.body.code).toBe('REFUND_NOT_ALLOWED');
    expect(bySender.body.message).toBe(
      'Você não pode devolver esta movimentação.',
    );

    const transferByStranger = await refund(
      stranger.token,
      sent.body.id,
      'rev-str-trf',
    ).expect(422);
    expect(transferByStranger.body.code).toBe('REFUND_NOT_ALLOWED');

    const depositByStranger = await refund(
      stranger.token,
      deposited.body.id,
      'rev-str',
    ).expect(422);
    expect(depositByStranger.body.code).toBe('REFUND_NOT_ALLOWED');
    expect((await getAccount(sender.token)).body.balance).toBe(7_500);
    expect((await getAccount(recipient.token)).body.balance).toBe(2_500);
  });

  it('rejects an unknown or malformed transaction id', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');

    const unknown = await refund(
      user.token,
      `txn_${randomUUIDv7()}`,
      'rev-missing',
    ).expect(404);
    expect(unknown.body.code).toBe('TRANSACTION_NOT_FOUND');

    const invalid = await refund(
      user.token,
      'not-a-transaction',
      'rev-bad',
    ).expect(400);
    expect(invalid.body.code).toBe('VALIDATION_FAILED');
  });

  it('rejects an unauthenticated refund', async () => {
    await request(app.getHttpServer())
      .post(`/accounts/me/transactions/txn_${randomUUIDv7()}/refund`)
      .set('Idempotency-Key', 'rev-anon')
      .expect(401);
  });

  it('serializes concurrent refunds of the same transaction', async () => {
    const user = await registerAndSignIn('Hállan Costa', 'hallan@example.com');
    const deposited = await deposit(user.token, 10_000, 'dep-1').expect(201);

    const results = await Promise.all([
      refund(user.token, deposited.body.id, 'rev-a'),
      refund(user.token, deposited.body.id, 'rev-b'),
    ]);

    const statuses = results
      .map((result) => result.status)
      .sort((left, right) => left - right);
    expect(statuses).toEqual([201, 409]);
    const failed = results.find((result) => result.status === 409);
    expect(failed?.body.code).toBe('ALREADY_REFUNDED');
    expect((await getAccount(user.token)).body.balance).toBe(0);

    const refunds = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total
         FROM transactions AS refund
        WHERE refund.type = 'REFUND'`,
    );
    expect(refunds.rows[0]?.total).toBe(1);
  });
});
