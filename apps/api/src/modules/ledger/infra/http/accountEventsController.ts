import {
  Controller,
  Header,
  Inject,
  MessageEvent,
  Req,
  Sse,
} from '@nestjs/common';
import type { Request } from 'express';
import { Logger } from 'nestjs-pino';
import { Observable } from 'rxjs';
import { MetricsService } from '@/metrics/metricsService.js';
import type { AuthenticatedUser } from '@/modules/auth/infra/http/authenticatedRequest.js';
import { CurrentUser } from '@/modules/auth/infra/http/currentUser.js';
import { ACCOUNT_UPDATED_EVENT } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';

const HEARTBEAT_INTERVAL_MS = 25_000;

@Controller('accounts')
export class AccountEventsController {
  constructor(
    @Inject(AccountEventPublisher)
    private readonly publisher: AccountEventPublisher,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  /**
   * Long-lived SSE stream of `account.updated` events for the caller's
   * account only. A `ready` event is sent as soon as the subscription is
   * in place; heartbeats every ~25s keep intermediaries from closing the
   * idle connection.
   */
  @Sse('me/events')
  @Header('Cache-Control', 'no-cache, no-transform')
  @Header('Connection', 'keep-alive')
  @Header('X-Accel-Buffering', 'no')
  async events(
    @CurrentUser() current: AuthenticatedUser,
    @Req() request: Request,
  ): Promise<Observable<MessageEvent>> {
    const account = await this.accounts.findByUserId(current.id);
    if (!account) {
      throw new AccountNotFoundError();
    }

    request.socket.setTimeout(0);
    request.socket.setNoDelay(true);

    const accountPublicId = account.publicId;

    return new Observable<MessageEvent>((subscriber) => {
      let cleanedUp = false;
      const unsubscribe = this.publisher.subscribe(
        accountPublicId,
        (event) => {
          subscriber.next({
            type: ACCOUNT_UPDATED_EVENT,
            data: event,
          });
          this.metrics.recordSseEventSent(ACCOUNT_UPDATED_EVENT);
          this.logger.log({
            msg: 'sse event sent',
            accountPublicId,
            transactionPublicId: event.transactionPublicId,
            transactionType: event.transactionType,
            event: ACCOUNT_UPDATED_EVENT,
          });
        },
      );

      this.metrics.incrementSseConnections();
      this.logger.log({
        msg: 'sse connection opened',
        accountPublicId,
      });

      subscriber.next({
        type: 'ready',
        data: { accountPublicId },
      });

      const heartbeat = setInterval(() => {
        subscriber.next({
          type: 'heartbeat',
          data: { ts: Date.now() },
        });
        this.metrics.recordSseEventSent('heartbeat');
      }, HEARTBEAT_INTERVAL_MS);

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        clearInterval(heartbeat);
        unsubscribe();
        this.metrics.decrementSseConnections();
        this.logger.log({
          msg: 'sse connection closed',
          accountPublicId,
        });
      };

      const onClose = (): void => {
        cleanup();
        if (!subscriber.closed) {
          subscriber.complete();
        }
      };
      request.on('close', onClose);

      return () => {
        request.off('close', onClose);
        cleanup();
      };
    });
  }
}
