import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
} from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '@/modules/auth/infra/http/authenticatedRequest.js';
import { CurrentUser } from '@/modules/auth/infra/http/currentUser.js';
import { DomainError } from '@/shared/domain/domainError.js';
import {
  TransferFunds,
  type TransferFundsResult,
} from '@/modules/ledger/application/commands/transferFunds.js';
import { LookupRecipient } from '@/modules/ledger/application/queries/lookupRecipient.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { IdempotencyKeyConflictError } from '@/modules/ledger/domain/errors/idempotencyKeyConflictError.js';
import { InsufficientFundsError } from '@/modules/ledger/domain/errors/insufficientFundsError.js';
import { SelfTransferError } from '@/modules/ledger/domain/errors/selfTransferError.js';
import { MetricsService } from '@/metrics/metricsService.js';
import { toCentsNumber } from './cents.js';
import { parseIdempotencyKey } from './parseIdempotencyKey.js';
import {
  type LookupQuery,
  lookupQuerySchema,
} from './requests/lookupRequest.js';
import {
  type TransferRequest,
  transferRequestSchema,
} from './requests/transferRequest.js';

export type LookupRecipientResponse = {
  accountNumber: string;
  displayName: string;
};

export type TransferResponse = {
  id: string;
  type: 'TRANSFER';
  amount: number;
  destinationAccountNumber: string;
  destinationDisplayName: string;
  balanceAfter: number;
  entryId: string;
  createdAt: string;
};

@Controller('accounts')
export class TransferController {
  constructor(
    @Inject(LookupRecipient) private readonly lookupRecipient: LookupRecipient,
    @Inject(TransferFunds) private readonly transferFunds: TransferFunds,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  @Get('lookup')
  async lookup(
    @CurrentUser() current: AuthenticatedUser,
    @Query({ schema: lookupQuerySchema }) query: LookupQuery,
  ): Promise<LookupRecipientResponse> {
    try {
      const result = await this.lookupRecipient.execute({
        userId: current.id,
        accountNumber: query.accountNumber,
      });
      this.metrics.recordTransferLookup('success');
      this.logger.log({
        msg: 'transfer recipient looked up',
        accountNumber: result.accountNumber,
      });
      return result;
    } catch (error) {
      this.metrics.recordTransferLookup(lookupOutcome(error));
      throw error;
    }
  }

  @Post('me/transfers')
  @HttpCode(HttpStatus.CREATED)
  async transfer(
    @CurrentUser() current: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Body({ schema: transferRequestSchema }) body: TransferRequest,
  ): Promise<TransferResponse> {
    try {
      const result = await this.transferFunds.execute({
        userId: current.id,
        destinationAccountNumber: body.destinationAccountNumber,
        amount: BigInt(body.amount),
        idempotencyKey: parseIdempotencyKey(idempotencyKeyHeader),
      });
      this.metrics.recordTransfer(
        result.replayed ? 'replay' : 'success',
        result.replayed ? undefined : toCentsNumber(result.amount),
      );
      this.logger.log({
        msg: result.replayed ? 'transfer replayed' : 'transfer completed',
        transactionPublicId: result.transaction.publicId,
        amount: toCentsNumber(result.amount),
        replayed: result.replayed,
      });
      return toTransferResponse(result);
    } catch (error) {
      this.metrics.recordTransfer(transferOutcome(error));
      throw error;
    }
  }
}

const toTransferResponse = (result: TransferFundsResult): TransferResponse => {
  const entry = result.transaction.entries.find(
    (item) => item.accountPublicId === result.sourceAccountPublicId,
  );
  if (!entry) {
    throw new Error('Transfer is missing the source ledger entry');
  }

  return {
    id: result.transaction.publicId,
    type: 'TRANSFER',
    amount: toCentsNumber(result.amount),
    destinationAccountNumber: result.destinationAccountNumber,
    destinationDisplayName: result.destinationDisplayName,
    balanceAfter: toCentsNumber(result.sourceBalanceAfter),
    entryId: entry.publicId,
    createdAt: result.transaction.createdAt.toISOString(),
  };
};

const transferOutcome = (error: unknown): string => {
  if (error instanceof InsufficientFundsError) {
    return 'insufficient_funds';
  }
  if (error instanceof SelfTransferError) {
    return 'self_transfer';
  }
  if (error instanceof AccountNotFoundError) {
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

const lookupOutcome = (error: unknown): string => {
  if (error instanceof SelfTransferError) {
    return 'self_transfer';
  }
  if (error instanceof AccountNotFoundError) {
    return 'not_found';
  }
  return 'error';
};
