import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '@/modules/auth/infra/http/authenticatedRequest.js';
import { CurrentUser } from '@/modules/auth/infra/http/currentUser.js';
import { DomainError } from '@/shared/domain/domainError.js';
import {
  RefundTransaction,
  type RefundTransactionResult,
} from '@/modules/ledger/application/commands/refundTransaction.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { AlreadyReversedError } from '@/modules/ledger/domain/errors/alreadyReversedError.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import { RefundNotAllowedError } from '@/modules/ledger/domain/errors/refundNotAllowedError.js';
import { RefundNotSupportedError } from '@/modules/ledger/domain/errors/refundNotSupportedError.js';
import { TransactionNotFoundError } from '@/modules/ledger/domain/errors/transactionNotFoundError.js';
import { isDepositMethod } from '@/modules/ledger/domain/depositMethod.js';
import { MetricsService } from '@/metrics/metricsService.js';
import { toCentsNumber } from './cents.js';
import { parseIdempotencyKey } from './parseIdempotencyKey.js';
import {
  type RefundParams,
  refundParamsSchema,
} from './requests/refundRequest.js';

export type RefundResponse = {
  id: string;
  type: 'REFUND';
  amount: number;
  originalId: string;
  originalType: string;
  method?: string;
  counterpartyName?: string;
  counterpartyAccountNumber?: string;
  balanceAfter: number;
  entryId: string;
  createdAt: string;
};

@Controller('accounts')
export class RefundController {
  constructor(
    @Inject(RefundTransaction)
    private readonly refundTransaction: RefundTransaction,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  @Post('me/transactions/:transactionId/refund')
  @HttpCode(HttpStatus.CREATED)
  async refund(
    @CurrentUser() current: AuthenticatedUser,
    @Param({ schema: refundParamsSchema }) params: RefundParams,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
  ): Promise<RefundResponse> {
    try {
      const result = await this.refundTransaction.execute({
        userId: current.id,
        transactionPublicId: params.transactionId,
        idempotencyKey: parseIdempotencyKey(idempotencyKeyHeader),
      });
      this.metrics.recordRefund(
        result.replayed ? 'replay' : 'success',
        result.originalType,
        result.replayed ? undefined : toCentsNumber(result.amount),
      );
      this.logger.log({
        msg: result.replayed ? 'refund replayed' : 'refund completed',
        transactionPublicId: result.transaction.publicId,
        originalPublicId: result.originalPublicId,
        originalType: result.originalType,
        amount: toCentsNumber(result.amount),
        replayed: result.replayed,
      });
      return toRefundResponse(result);
    } catch (error) {
      this.metrics.recordRefund(
        refundOutcome(error),
        undefined,
      );
      throw error;
    }
  }
}

const toRefundResponse = (
  result: RefundTransactionResult,
): RefundResponse => {
  const entry = result.transaction.entries.find(
    (item) => item.accountPublicId === result.accountPublicId,
  );
  if (!entry) {
    throw new Error('Refund is missing the account ledger entry');
  }

  const method = isDepositMethod(result.transaction.metadata?.method)
    ? result.transaction.metadata.method
    : undefined;
  const counterparty = counterpartyFromRefund(
    result.transaction.metadata,
    entry.amount,
  );

  return {
    id: result.transaction.publicId,
    type: 'REFUND',
    amount: toCentsNumber(result.amount),
    originalId: result.originalPublicId,
    originalType: result.originalType,
    ...(method ? { method } : {}),
    ...(counterparty.counterpartyName
      ? { counterpartyName: counterparty.counterpartyName }
      : {}),
    ...(counterparty.counterpartyAccountNumber
      ? {
          counterpartyAccountNumber: counterparty.counterpartyAccountNumber,
        }
      : {}),
    balanceAfter: toCentsNumber(result.accountBalanceAfter),
    entryId: entry.publicId,
    createdAt: result.transaction.createdAt.toISOString(),
  };
};

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const counterpartyFromRefund = (
  metadata: Record<string, unknown> | null,
  amount: bigint,
): { counterpartyName?: string; counterpartyAccountNumber?: string } => {
  // Money coming back to the original sender (amount > 0) still names the
  // original destination; money leaving the recipient names the original source.
  const returningToSender = amount > 0n;
  return {
    counterpartyName: metadataString(
      metadata,
      returningToSender ? 'destinationDisplayName' : 'sourceDisplayName',
    ),
    counterpartyAccountNumber: metadataString(
      metadata,
      returningToSender
        ? 'destinationAccountNumber'
        : 'sourceAccountNumber',
    ),
  };
};

const refundOutcome = (error: unknown): string => {
  if (error instanceof AlreadyRefundedError) {
    return 'already_refunded';
  }
  if (error instanceof AlreadyReversedError) {
    return 'already_reversed';
  }
  if (error instanceof RefundNotAllowedError) {
    return 'not_allowed';
  }
  if (error instanceof RefundNotSupportedError) {
    return 'not_supported';
  }
  if (error instanceof TransactionNotFoundError) {
    return 'not_found';
  }
  if (error instanceof IdempotencyKeyConflictError) {
    return 'conflict';
  }
  if (error instanceof DomainError) {
    return 'error';
  }
  return 'error';
};
