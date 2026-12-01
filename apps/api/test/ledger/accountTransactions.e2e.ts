import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';

describe('account transactions (e2e)', () => {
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
  ): Promise<{ token: string }> => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name, email, password })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return { token: login.body.accessToken as string };
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const deposit = (token: string, amount: number, key: string) =>
    request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set(auth(token))
      .set('Idempotency-Key', key)
      .send({ amount, method: 'Pix' });

  const listTransactions = (
    token: string,
    query: { cursor?: string; limit?: number } = {},
  ) =>
    request(app.getHttpServer())
      .get('/accounts/me/transactions')
      .query(query)
      .set(auth(token));

  it('rejects an unauthenticated listing', async () => {
    await request(app.getHttpServer())
      .get('/accounts/me/transactions')
      .expect(401);
  });

  it('rejects an invalid cursor', async () => {
    const user = await registerAndSignIn(
      'Maria Silva',
      `maria.${randomUUID()}@example.com`,
    );

    const response = await listTransactions(user.token, {
      cursor: 'not-a-cursor',
    }).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('pages movements newest first and isolates accounts', async () => {
    const owner = await registerAndSignIn(
      'Maria Silva',
      `maria.${randomUUID()}@example.com`,
    );
    const stranger = await registerAndSignIn(
      'João Souza',
      `joao.${randomUUID()}@example.com`,
    );

    for (let index = 1; index <= 5; index += 1) {
      await deposit(owner.token, index * 100, `dep-page-${index}`).expect(201);
    }
    await deposit(stranger.token, 9_900, 'dep-stranger').expect(201);

    const first = await listTransactions(owner.token, { limit: 2 }).expect(200);
    expect(first.body.transactions).toHaveLength(2);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    expect(first.body.transactions[0].amount).toBe(500);
    expect(first.body.transactions[1].amount).toBe(400);
    expect(first.body.transactions[0]).toEqual(
      expect.objectContaining({
        type: 'DEPOSIT',
        method: 'Pix',
        refunded: false,
        reversed: false,
        refundable: true,
      }),
    );

    const second = await listTransactions(owner.token, {
      limit: 2,
      cursor: first.body.nextCursor as string,
    }).expect(200);
    expect(second.body.transactions).toHaveLength(2);
    expect(second.body.transactions[0].amount).toBe(300);
    expect(second.body.transactions[1].amount).toBe(200);
    expect(second.body.nextCursor).toEqual(expect.any(String));

    const third = await listTransactions(owner.token, {
      limit: 2,
      cursor: second.body.nextCursor as string,
    }).expect(200);
    expect(third.body.transactions).toHaveLength(1);
    expect(third.body.transactions[0].amount).toBe(100);
    expect(third.body.nextCursor).toBeNull();

    const strangerPage = await listTransactions(stranger.token, {
      limit: 20,
    }).expect(200);
    expect(strangerPage.body.transactions).toHaveLength(1);
    expect(strangerPage.body.transactions[0].amount).toBe(9_900);
    expect(strangerPage.body.nextCursor).toBeNull();
  });
});
