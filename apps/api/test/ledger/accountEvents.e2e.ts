import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '@/appModule.js';
import { ACCOUNT_UPDATED_EVENT } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { resetDatabase } from '@test/support/resetDatabase.js';

const password = 's3nha-forte';

type SseFrame = {
  event: string;
  data: string;
};

const parseSseFrames = (raw: string): SseFrame[] => {
  const frames: SseFrame[] = [];
  for (const block of raw.split('\n\n')) {
    if (block.trim() === '') {
      continue;
    }
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        event = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trimStart());
      }
    }
    frames.push({ event, data: dataLines.join('\n') });
  }
  return frames;
};

describe('account events (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;
  let baseUrl: string;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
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
  ): Promise<{ token: string; accountNumber: string }> => {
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
    return { token, accountNumber: account.body.accountNumber as string };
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

  const openEventStream = async (token: string) => {
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/accounts/me/events`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
      },
      signal: controller.signal,
    });
    if (response.status !== 200 || !response.body) {
      controller.abort();
      throw new Error(`SSE status ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const frames: SseFrame[] = [];

    const readMore = async (): Promise<void> => {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      frames.splice(0, frames.length, ...parseSseFrames(buffer));
    };

    const waitFor = async (eventName: string, timeoutMs = 5_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = frames.find((frame) => frame.event === eventName);
        if (found) {
          return found;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          break;
        }
        await Promise.race([
          readMore(),
          new Promise((resolve) => {
            setTimeout(resolve, remaining);
          }),
        ]);
      }
      throw new Error(
        `Timed out waiting for SSE event "${eventName}". Received: ${JSON.stringify(frames)}`,
      );
    };

    const close = () => {
      controller.abort();
      void reader.cancel().catch(() => undefined);
    };

    return { waitFor, close, frames };
  };

  it('rejects an unauthenticated stream', async () => {
    await request(app.getHttpServer()).get('/accounts/me/events').expect(401);
  });

  it('pushes account.updated to the recipient after a transfer commits', async () => {
    const sender = await registerAndSignIn(
      'Hállan Costa',
      `hallan.${randomUUID()}@example.com`,
    );
    const recipient = await registerAndSignIn(
      'Maria Silva',
      `maria.${randomUUID()}@example.com`,
    );
    const stranger = await registerAndSignIn(
      'João Souza',
      `joao.${randomUUID()}@example.com`,
    );

    await deposit(sender.token, 2_500, 'dep-sse-1').expect(201);

    const recipientStream = await openEventStream(recipient.token);
    const strangerStream = await openEventStream(stranger.token);
    try {
      await recipientStream.waitFor('ready');
      await strangerStream.waitFor('ready');

      const transferResponse = await transfer(
        sender.token,
        recipient.accountNumber,
        2_500,
        'trf-sse-1',
      ).expect(201);

      const frame = await recipientStream.waitFor(ACCOUNT_UPDATED_EVENT);
      const payload = JSON.parse(frame.data) as {
        type: string;
        transactionPublicId: string;
        transactionType: string;
        amount: number;
        counterpartyName?: string;
      };

      expect(payload).toMatchObject({
        type: ACCOUNT_UPDATED_EVENT,
        transactionPublicId: transferResponse.body.id,
        transactionType: 'TRANSFER',
        amount: 2_500,
        counterpartyName: 'Hállan Costa',
      });

      await expect(
        strangerStream.waitFor(ACCOUNT_UPDATED_EVENT, 400),
      ).rejects.toThrow(/Timed out/);
    } finally {
      recipientStream.close();
      strangerStream.close();
    }
  });
});
