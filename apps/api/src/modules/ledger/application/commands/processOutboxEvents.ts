import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { MetricsService } from '@/metrics/metricsService.js';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import { amountToCentsNumber } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { CompensationReason } from '@/modules/ledger/domain/compensation.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { InvalidOutboxEventError } from '@/modules/ledger/domain/errors/invalidOutboxEventError.js';
import { SettlementFailedError } from '@/modules/ledger/domain/errors/settlementFailedError.js';
import {
  type OutboxEvent,
  OutboxEventType,
  type OutboxRetryPolicy,
  parseSettlementRequestedPayload,
  retryDelayMs,
  type SettlementRequestedPayload,
} from '@/modules/ledger/domain/outboxEvent.js';
import { OutboxRepository } from '@/modules/ledger/domain/ports/outboxRepository.js';
import { TransferSettlement } from '@/modules/ledger/domain/ports/transferSettlement.js';
import { OUTBOX_CONFIG } from '@/modules/ledger/infra/outbox/outboxConfig.js';
import { ReverseInconsistentTransfer } from './reverseInconsistentTransfer.js';

/**
 * Result of one outbox row, also the `outcome` label of
 * `outbox_events_processed_total`.
 */
export const OutboxOutcome = {
  /** Settlement succeeded. */
  SETTLED: 'settled',
  /** Settlement failed and the transfer is reversed (new or existing reversal). */
  REVERSED: 'reversed',
  /** Nothing left to do (the user already refunded the transfer). */
  SKIPPED: 'skipped',
  /** Transient error; the row is due again after a backoff. */
  RETRIED: 'retried',
  /** Gave up: max attempts reached or the row is invalid. */
  DEAD: 'dead',
} as const;

export type OutboxOutcome = (typeof OutboxOutcome)[keyof typeof OutboxOutcome];

/**
 * Processes one batch of due outbox rows. The rows stay locked
 * (FOR UPDATE SKIP LOCKED) in this UnitOfWork while each one is handled, so
 * two workers never run the same row at the same time; if the process dies
 * the transaction rolls back and the rows are picked up again. The work
 * itself (a reversal) commits in its own UnitOfWork and is idempotent, so a
 * row handled twice still produces at most one reversal.
 */
@Injectable()
export class ProcessOutboxEvents {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(TransferSettlement)
    private readonly settlement: TransferSettlement,
    @Inject(ReverseInconsistentTransfer)
    private readonly reverseInconsistentTransfer: ReverseInconsistentTransfer,
    @Inject(OUTBOX_CONFIG) private readonly retryPolicy: OutboxRetryPolicy,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  /** Returns how many rows were claimed (a full batch means more may be due). */
  async execute(batchSize: number): Promise<number> {
    return this.unitOfWork.run(async (tx) => {
      const events = await this.outbox.claimDue(batchSize, tx);
      for (const event of events) {
        const outcome = await this.handle(event, tx);
        this.metrics.recordOutboxEvent(event.type, outcome);
      }
      return events.length;
    });
  }

  private async handle(
    event: OutboxEvent,
    tx: TransactionContext,
  ): Promise<OutboxOutcome> {
    try {
      const outcome = await this.dispatch(event);
      await this.outbox.markProcessed(event.id, tx);
      return outcome;
    } catch (error) {
      return this.fail(event, error, tx);
    }
  }

  private async dispatch(event: OutboxEvent): Promise<OutboxOutcome> {
    if (event.type !== OutboxEventType.SETTLEMENT_REQUESTED) {
      throw new InvalidOutboxEventError(
        `Tipo de evento desconhecido: ${event.type}`,
      );
    }
    const payload = parseSettlementRequestedPayload(event.payload);
    if (!payload) {
      throw new InvalidOutboxEventError(
        'Payload inválido para settlement.requested',
      );
    }
    return this.settle(payload);
  }

  private async settle(
    payload: SettlementRequestedPayload,
  ): Promise<OutboxOutcome> {
    try {
      await this.settlement.settle(payload);
      return OutboxOutcome.SETTLED;
    } catch (error) {
      if (!(error instanceof SettlementFailedError)) {
        throw error;
      }
      return this.reverse(payload);
    }
  }

  private async reverse(
    payload: SettlementRequestedPayload,
  ): Promise<OutboxOutcome> {
    try {
      const { reversal, created } =
        await this.reverseInconsistentTransfer.execute({
          transactionPublicId: payload.transactionPublicId,
        });
      if (created) {
        const credited = reversal.entries.find((entry) => entry.amount > 0n);
        this.metrics.recordTransfer('reversed');
        this.metrics.recordReversal(
          'success',
          'TRANSFER',
          credited ? amountToCentsNumber(credited.amount) : undefined,
        );
        this.logger.log({
          msg: 'transfer reversed by the system after a settlement failure',
          transactionPublicId: payload.transactionPublicId,
          reversalTransactionPublicId: reversal.publicId,
          reversalReason: CompensationReason.INCONSISTENCY,
        });
      }
      return OutboxOutcome.REVERSED;
    } catch (error) {
      if (error instanceof AlreadyRefundedError) {
        this.logger.warn({
          msg: 'settlement failure ignored: transfer was already refunded',
          transactionPublicId: payload.transactionPublicId,
        });
        return OutboxOutcome.SKIPPED;
      }
      throw error;
    }
  }

  private async fail(
    event: OutboxEvent,
    error: unknown,
    tx: TransactionContext,
  ): Promise<OutboxOutcome> {
    const attempts = event.attempts + 1;
    const message = error instanceof Error ? error.message : String(error);
    const invalid = error instanceof InvalidOutboxEventError;

    if (invalid || attempts >= this.retryPolicy.maxAttempts) {
      await this.outbox.markDead(event.id, { attempts, error: message }, tx);
      this.logger.error({
        msg: 'outbox event is dead',
        err: error,
        outboxEventId: event.id.toString(),
        outboxEventType: event.type,
        attempts,
      });
      return OutboxOutcome.DEAD;
    }

    const delayMs = retryDelayMs(attempts, this.retryPolicy);
    await this.outbox.scheduleRetry(
      event.id,
      { attempts, error: message, delayMs },
      tx,
    );
    this.logger.warn({
      msg: 'outbox event failed, will retry',
      err: error,
      outboxEventId: event.id.toString(),
      outboxEventType: event.type,
      attempts,
      retryInMs: delayMs,
    });
    return OutboxOutcome.RETRIED;
  }
}
