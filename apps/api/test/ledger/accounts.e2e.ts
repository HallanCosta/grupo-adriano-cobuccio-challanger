import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import { UnitOfWork } from '@/shared/application/ports/unitOfWork.js';
import {
  AccountType,
  SYSTEM_ACCOUNT_OPENING_CENTS,
} from '@/modules/ledger/domain/accountType.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import {
  ACCOUNT_NUMBER_PATTERN,
  checkDigitFor,
  isValidAccountNumber,
} from '@/modules/ledger/domain/accountNumber.js';
import {
  publicIdPattern,
  PublicIdPrefix,
} from '@/modules/ledger/domain/publicId.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const credentials = {
  name: 'Maria Silva',
  email: 'maria@example.com',
  password: 's3nha-forte',
};

describe('accounts (e2e)', () => {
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
    email = credentials.email,
  ): Promise<{ token: string; userId: string }> => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ ...credentials, email })
      .expect(201);
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: credentials.password })
      .expect(200);
    return { token: response.body.accessToken, userId: response.body.user.id };
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const deposit = (token: string, body: object, idempotencyKey: string) =>
    request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set(auth(token))
      .set('Idempotency-Key', idempotencyKey)
      .send(body);

  const getAccount = (token: string) =>
    request(app.getHttpServer()).get('/accounts/me').set(auth(token));

  const countDeposits = async (userId: string): Promise<number> => {
    const result = await db.query<{ total: string }>(
      `SELECT count(DISTINCT txn.id)::text AS total
         FROM transactions AS txn
         INNER JOIN ledger_entries AS ledger
           ON ledger.transaction_id = txn.id
         INNER JOIN accounts AS account
           ON account.id = ledger.account_id
        WHERE account.user_id = $1
          AND txn.type = 'DEPOSIT'`,
      [userId],
    );
    return Number(result.rows[0]?.total ?? 0);
  };

  it('GET /accounts/me returns a zero balance and no movements for a new user', async () => {
    const { token } = await registerAndSignIn();

    const response = await getAccount(token).expect(200);

    expect(response.body).toEqual({
      accountId: expect.stringMatching(publicIdPattern(PublicIdPrefix.account)),
      accountNumber: expect.stringMatching(ACCOUNT_NUMBER_PATTERN),
      balance: 0,
      transactions: [],
    });
  });

  it('deposits cents from EXTERNAL_CASH and returns the new balance', async () => {
    const { token, userId } = await registerAndSignIn();

    const response = await deposit(
      token,
      { amount: 10_000, method: 'Pix' },
      'deposit-pix-1',
    ).expect(201);

    expect(response.body).toEqual({
      id: expect.stringMatching(publicIdPattern(PublicIdPrefix.transaction)),
      type: 'DEPOSIT',
      amount: 10_000,
      method: 'Pix',
      balanceAfter: 10_000,
      entryId: expect.stringMatching(
        publicIdPattern(PublicIdPrefix.ledgerEntry),
      ),
      createdAt: expect.any(String),
    });

    const account = await getAccount(token).expect(200);
    expect(account.body).toEqual({
      accountId: expect.stringMatching(publicIdPattern(PublicIdPrefix.account)),
      accountNumber: expect.stringMatching(ACCOUNT_NUMBER_PATTERN),
      balance: 10_000,
      transactions: [
        {
          id: response.body.id,
          type: 'DEPOSIT',
          amount: 10_000,
          balanceAfter: 10_000,
          method: 'Pix',
          refunded: false,
          reversed: false,
          refundable: true,
          createdAt: response.body.createdAt,
        },
      ],
    });

    const entries = await db.query<{
      account_type: string;
      amount: string;
      balance_after: string;
    }>(
      `SELECT account.type AS account_type,
              ledger.amount::text AS amount,
              ledger.balance_after::text AS balance_after
         FROM ledger_entries AS ledger
         INNER JOIN accounts AS account
           ON account.id = ledger.account_id
         INNER JOIN transactions AS txn
           ON txn.id = ledger.transaction_id
        WHERE txn.public_id = $1
        ORDER BY account.type::text`,
      [response.body.id],
    );

    expect(entries.rows).toEqual([
      {
        account_type: 'EXTERNAL_CASH',
        amount: '-10000',
        balance_after: String(SYSTEM_ACCOUNT_OPENING_CENTS - 10_000n),
      },
      {
        account_type: 'USER',
        amount: '10000',
        balance_after: '10000',
      },
    ]);
    expect(await countDeposits(userId)).toBe(1);
  });

  it('keeps balance_after correct after several deposits in a row', async () => {
    const { token } = await registerAndSignIn();

    await deposit(token, { amount: 50, method: 'Pix' }, 'd1').expect(201);
    await deposit(token, { amount: 25, method: 'Boleto' }, 'd2').expect(201);
    const third = await deposit(
      token,
      { amount: 10, method: 'Pix' },
      'd3',
    ).expect(201);

    expect(third.body.balanceAfter).toBe(85);

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(85);
    expect(account.body.transactions).toHaveLength(3);
    expect(
      account.body.transactions.map(
        (item: { amount: number; balanceAfter: number; method: string }) => ({
          amount: item.amount,
          balanceAfter: item.balanceAfter,
          method: item.method,
        }),
      ),
    ).toEqual([
      { amount: 10, balanceAfter: 85, method: 'Pix' },
      { amount: 25, balanceAfter: 75, method: 'Boleto' },
      { amount: 50, balanceAfter: 50, method: 'Pix' },
    ]);
  });

  it('returns only the six most recent movements', async () => {
    const { token } = await registerAndSignIn();

    for (let index = 1; index <= 7; index += 1) {
      await deposit(
        token,
        { amount: 100, method: 'Pix' },
        `seq-${index}`,
      ).expect(201);
    }

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(700);
    expect(account.body.transactions).toHaveLength(6);
    expect(
      account.body.transactions.map(
        (item: { balanceAfter: number }) => item.balanceAfter,
      ),
    ).toEqual([700, 600, 500, 400, 300, 200]);
  });

  it('reconciles the last balance_after with the sum of amounts after a deposit', async () => {
    const { token } = await registerAndSignIn();
    await deposit(token, { amount: 1_500, method: 'Pix' }, 'recon-1').expect(
      201,
    );

    const result = await db.query<{
      account_type: string;
      last_balance: string | null;
      sum_amount: string;
    }>(
      `SELECT account.type AS account_type,
              (
                SELECT ledger.balance_after::text
                  FROM ledger_entries AS ledger
                 WHERE ledger.account_id = account.id
                 ORDER BY ledger.id DESC
                 LIMIT 1
              ) AS last_balance,
              coalesce(sum(ledger.amount), 0)::text AS sum_amount
         FROM accounts AS account
         LEFT JOIN ledger_entries AS ledger
           ON ledger.account_id = account.id
        GROUP BY account.id, account.type
        ORDER BY account.type::text`,
    );

    for (const row of result.rows) {
      const sumAmount = BigInt(row.sum_amount);
      if (row.last_balance === null) {
        expect(sumAmount).toBe(0n);
        continue;
      }
      expect(BigInt(row.last_balance)).toBe(sumAmount);
    }

    const cash = result.rows.find(
      (row) => row.account_type === 'EXTERNAL_CASH',
    );
    const account = result.rows.find(
      (row) => row.account_type === 'USER',
    );
    expect(BigInt(cash?.last_balance ?? '0')).toBe(
      SYSTEM_ACCOUNT_OPENING_CENTS - 1_500n,
    );
    expect(BigInt(account?.last_balance ?? '0')).toBe(1_500n);
  });

  it('returns 422 when EXTERNAL_CASH cannot cover the amount and does not post', async () => {
    const { token, userId } = await registerAndSignIn();
    const tooMuch = Number(SYSTEM_ACCOUNT_OPENING_CENTS) + 1;

    const response = await deposit(
      token,
      { amount: tooMuch, method: 'Pix' },
      'too-big',
    ).expect(422);

    expect(response.body).toEqual({
      statusCode: 422,
      code: 'INSUFFICIENT_SYSTEM_FUNDS',
      message: 'Não há fundos suficientes para este depósito',
    });
    expect(await countDeposits(userId)).toBe(0);

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(0);
  });

  it('returns 422 on a second deposit after the system account is exhausted', async () => {
    const { token } = await registerAndSignIn();

    await deposit(
      token,
      { amount: Number(SYSTEM_ACCOUNT_OPENING_CENTS), method: 'Pix' },
      'drain',
    ).expect(201);

    const response = await deposit(
      token,
      { amount: 1, method: 'Pix' },
      'after-drain',
    ).expect(422);
    expect(response.body.code).toBe('INSUFFICIENT_SYSTEM_FUNDS');

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(Number(SYSTEM_ACCOUNT_OPENING_CENTS));
  });

  it('replays an idempotent retry without posting twice', async () => {
    const { token, userId } = await registerAndSignIn();
    const body = { amount: 2_500, method: 'Pix' };

    const first = await deposit(token, body, 'same-key').expect(201);
    const second = await deposit(token, body, 'same-key').expect(201);

    expect(second.body).toEqual(first.body);
    expect(await countDeposits(userId)).toBe(1);

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(2_500);
    expect(account.body.transactions).toHaveLength(1);
  });

  it('returns 409 when the same idempotency key is reused with a different payload', async () => {
    const { token, userId } = await registerAndSignIn();
    await deposit(token, { amount: 1_000, method: 'Pix' }, 'shared').expect(
      201,
    );

    const response = await deposit(
      token,
      { amount: 2_000, method: 'Pix' },
      'shared',
    ).expect(409);

    expect(response.body).toEqual({
      statusCode: 409,
      code: 'IDEMPOTENCY_KEY_CONFLICT',
      message: 'Esta chave de idempotência já foi usada com outro payload',
    });
    expect(await countDeposits(userId)).toBe(1);
  });

  it('applies concurrent deposits on the same account without a wrong balance_after', async () => {
    const { token, userId } = await registerAndSignIn();
    const amounts = [100, 200, 300, 400, 500];

    const responses = await Promise.all(
      amounts.map((amount, index) =>
        deposit(token, { amount, method: 'Pix' }, `concurrent-${index}`),
      ),
    );

    for (const response of responses) {
      expect(response.status).toBe(201);
    }

    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(total);
    expect(await countDeposits(userId)).toBe(amounts.length);

    const last = await db.query<{ last_balance: string; sum_amount: string }>(
      `SELECT (
                SELECT ledger.balance_after::text
                  FROM ledger_entries AS ledger
                 WHERE ledger.account_id = account.id
                 ORDER BY ledger.id DESC
                 LIMIT 1
              ) AS last_balance,
              coalesce(sum(ledger.amount), 0)::text AS sum_amount
         FROM accounts AS account
         LEFT JOIN ledger_entries AS ledger
           ON ledger.account_id = account.id
        WHERE account.user_id = $1
        GROUP BY account.id`,
      [userId],
    );
    expect(BigInt(last.rows[0]?.last_balance ?? '0')).toBe(
      BigInt(last.rows[0]?.sum_amount ?? '0'),
    );
    expect(Number(last.rows[0]?.last_balance)).toBe(total);
  });

  it('applies a concurrent retry of the same key only once', async () => {
    const { token, userId } = await registerAndSignIn();
    const body = { amount: 750, method: 'Pix' };

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => deposit(token, body, 'race-same-key')),
    );

    const successful = responses.filter((response) => response.status === 201);
    expect(successful).toHaveLength(5);
    expect(new Set(successful.map((response) => response.body.id)).size).toBe(
      1,
    );
    expect(await countDeposits(userId)).toBe(1);

    const account = await getAccount(token).expect(200);
    expect(account.body.balance).toBe(750);
  });

  it('adds a deposit to a account that already has a negative balance', async () => {
    const { token, userId } = await registerAndSignIn();
    const accounts = app.get(AccountRepository);
    const ledger = app.get(LedgerRepository);
    const unitOfWork = app.get(UnitOfWork);

    const cash = await accounts.findByType(AccountType.EXTERNAL_CASH);
    const account = await accounts.findByUserId(userId);
    if (!cash || !account) {
      throw new Error('Expected accounts to exist');
    }

    await unitOfWork.run((tx) =>
      ledger.post(
        {
          type: TransactionType.OPENING,
          postings: [
            { accountPublicId: account.publicId, amount: -4_000n },
            { accountPublicId: cash.publicId, amount: 4_000n },
          ],
        },
        tx,
      ),
    );

    const response = await deposit(
      token,
      { amount: 10_000, method: 'Pix' },
      'cover-negative',
    ).expect(201);

    expect(response.body.balanceAfter).toBe(6_000);
    const current = await getAccount(token).expect(200);
    expect(current.body.balance).toBe(6_000);
  });

  it('returns 401 without a token', async () => {
    const unauthenticatedDeposit = await request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set('Idempotency-Key', 'no-auth')
      .send({ amount: 100, method: 'Pix' })
      .expect(401);
    expect(unauthenticatedDeposit.body).toMatchObject({
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });

    const unauthenticatedGet = await request(app.getHttpServer())
      .get('/accounts/me')
      .expect(401);
    expect(unauthenticatedGet.body).toMatchObject({
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });
  });

  it('returns 400 with field errors for an invalid amount or method', async () => {
    const { token } = await registerAndSignIn();

    const invalidAmount = await deposit(
      token,
      { amount: 0, method: 'Pix' },
      'invalid-amount',
    ).expect(400);
    expect(invalidAmount.body.code).toBe('VALIDATION_FAILED');
    expect(invalidAmount.body.errors).toEqual(
      expect.arrayContaining([
        {
          field: 'amount',
          message: 'O valor deve ser maior que zero',
        },
      ]),
    );

    const invalidMethod = await deposit(
      token,
      { amount: 100, method: 'Cheque' },
      'invalid-method',
    ).expect(400);
    expect(invalidMethod.body.errors).toEqual(
      expect.arrayContaining([
        {
          field: 'method',
          message:
            'Informe uma forma de depósito válida (Pix ou Boleto)',
        },
      ]),
    );

    const missingKey = await request(app.getHttpServer())
      .post('/accounts/me/deposits')
      .set(auth(token))
      .send({ amount: 100, method: 'Pix' })
      .expect(400);
    expect(missingKey.body.errors).toEqual(
      expect.arrayContaining([
        {
          field: 'idempotencyKey',
          message: 'Informe a chave de idempotência',
        },
      ]),
    );
  });

  it('returns 400 when the method is Cartão de débito', async () => {
    const { token } = await registerAndSignIn();

    const response = await deposit(
      token,
      { amount: 100, method: 'Cartão de débito' },
      'debit-card-removed',
    ).expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.body.errors).toEqual(
      expect.arrayContaining([
        {
          field: 'method',
          message: 'Informe uma forma de depósito válida (Pix ou Boleto)',
        },
      ]),
    );
  });

  it('exposes a unique Brazilian-style account number on GET /accounts/me', async () => {
    const first = await registerAndSignIn();
    const second = await registerAndSignIn('joao@example.com');

    const firstAccount = await getAccount(first.token).expect(200);
    const secondAccount = await getAccount(second.token).expect(200);

    expect(isValidAccountNumber(firstAccount.body.accountNumber)).toBe(true);
    expect(isValidAccountNumber(secondAccount.body.accountNumber)).toBe(true);
    expect(firstAccount.body.accountNumber).not.toBe(
      secondAccount.body.accountNumber,
    );

    const stored = await db.query<{ account_number: string; type: string }>(
      // The reserved FAILURE_SIMULATION account (99999999-9) is not generated.
      "SELECT account_number, type FROM accounts WHERE type <> 'FAILURE_SIMULATION'",
    );
    const numbers = stored.rows.map((row) => row.account_number);
    expect(numbers).toHaveLength(4);
    expect(new Set(numbers).size).toBe(4);
    for (const accountNumber of numbers) {
      expect(isValidAccountNumber(accountNumber)).toBe(true);
    }
  });

  it('keeps the SQL check-digit function in sync with the domain', async () => {
    const result = await db.query<{ digit: string }>(
      'SELECT account_number_check_digit($1) AS digit',
      ['10000000'],
    );
    expect(result.rows[0]?.digit).toBe(checkDigitFor('10000000'));
    expect(result.rows[0]?.digit).toBe('8');
  });

  it('rejects an account number that does not match the format check', async () => {
    const existing = await db.query<{ id: string }>('SELECT id FROM accounts LIMIT 1');
    await expect(
      db.query('UPDATE accounts SET account_number = $1 WHERE id = $2', [
        '123',
        existing.rows[0]?.id,
      ]),
    ).rejects.toThrow(/account_number_format/);
  });
});
