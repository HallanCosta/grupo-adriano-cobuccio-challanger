import { Inject, Injectable } from '@nestjs/common';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import {
  ACCOUNT_UPDATED_EVENT,
  amountToCentsNumber,
} from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { toDisplayName } from '@/modules/ledger/domain/displayName.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { InsufficientFundsError } from '@/modules/ledger/domain/errors/insufficientFundsError.js';
import { SelfTransferError } from '@/modules/ledger/domain/errors/selfTransferError.js';
import { hashTransferRequest } from '@/modules/ledger/domain/idempotency.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { OutboxRepository } from '@/modules/ledger/domain/ports/outboxRepository.js';
import { TransferSettlement } from '@/modules/ledger/domain/ports/transferSettlement.js';
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import { CompensationReason } from '@/modules/ledger/domain/compensation.js';
import { OutboxEventType } from '@/modules/ledger/domain/outboxEvent.js';
import { SIMULATED_FAILURE_DISPLAY_NAME } from '@/modules/ledger/domain/simulatedFailureAccount.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import {
  SETTLEMENT_CONFIG,
  type SettlementConfig,
} from '@/modules/ledger/infra/settlement/settlementConfig.js';

export type TransferFundsInput = {
  userId: string;
  destinationAccountNumber: string;
  amount: bigint;
  idempotencyKey: string;
};

export const TransferStatus = {
  /** Committed and settled. */
  COMPLETED: 'COMPLETED',
  /**
   * Committed, waiting for downstream settlement. Used for the simulated
   * failure account so the debit appears before the system reversal.
   */
  PENDING_SETTLEMENT: 'PENDING_SETTLEMENT',
  /** Committed, failed downstream, and reversed by the system. */
  REVERSED: 'REVERSED',
} as const;

export type TransferStatus =
  (typeof TransferStatus)[keyof typeof TransferStatus];

export type TransferReversal = {
  transaction: Transaction;
  reason: typeof CompensationReason.INCONSISTENCY;
  /** Sender balance after the reversal credited the amount back. */
  sourceBalanceAfter: bigint;
};

export type TransferFundsResult = {
  status: TransferStatus;
  reversal?: TransferReversal;
  transaction: Transaction;
  sourceAccountPublicId: string;
  sourceBalanceAfter: bigint;
  destinationAccountNumber: string;
  destinationDisplayName: string;
  amount: bigint;
  replayed: boolean;
};

@Injectable()
export class TransferFunds {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(IdempotencyKeyRepository)
    private readonly idempotencyKeys: IdempotencyKeyRepository,
    @Inject(UserNameDirectory)
    private readonly userNames: UserNameDirectory,
    @Inject(AccountEventPublisher)
    private readonly accountEvents: AccountEventPublisher,
    @Inject(TransferSettlement)
    private readonly settlement: TransferSettlement,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(SETTLEMENT_CONFIG)
    private readonly settlementConfig: SettlementConfig,
  ) {}

  async execute(input: TransferFundsInput): Promise<TransferFundsResult> {
    if (input.amount <= 0n) {
      throw new Error('Transfer amount must be greater than zero');
    }

    const requestHash = hashTransferRequest(
      input.destinationAccountNumber,
      input.amount,
    );

    const result = await this.unitOfWork.run(async (tx) => {
      const reserved = await this.idempotencyKeys.reserve(
        {
          userId: input.userId,
          key: input.idempotencyKey,
          requestHash,
        },
        tx,
      );

      if (reserved.outcome === 'replay') {
        return this.loadReplay(reserved.transactionPublicId, input, tx);
      }

      const source = await this.accounts.findByUserId(input.userId, tx);
      if (!source) {
        throw new AccountNotFoundError();
      }
      if (source.accountNumber === input.destinationAccountNumber) {
        throw new SelfTransferError();
      }

      const destination = await this.accounts.findByAccountNumber(
        input.destinationAccountNumber,
        tx,
      );
      if (!destination) {
        throw new AccountNotFoundError();
      }

      const [destinationDisplayName, sourceName] = await Promise.all([
        this.destinationDisplayName(destination, tx),
        source.userId
          ? this.userNames.findNameByUserId(source.userId, tx)
          : Promise.resolve(null),
      ]);
      const sourceDisplayName = sourceName ? toDisplayName(sourceName) : '';
      if (!destinationDisplayName) {
        throw new AccountNotFoundError();
      }

      await this.accounts.lockByPublicIds(
        [source.publicId, destination.publicId],
        tx,
      );

      const sourceBalance = await this.accounts.getBalance(source.publicId, tx);
      if (sourceBalance < input.amount) {
        throw new InsufficientFundsError();
      }

      const transaction = await this.ledger.post(
        {
          type: TransactionType.TRANSFER,
          metadata: {
            sourceAccountNumber: source.accountNumber,
            destinationAccountNumber: destination.accountNumber,
            sourceDisplayName,
            destinationDisplayName,
          },
          postings: [
            { accountPublicId: source.publicId, amount: -input.amount },
            { accountPublicId: destination.publicId, amount: input.amount },
          ],
        },
        tx,
      );

      await this.idempotencyKeys.attachTransaction(
        reserved.id,
        transaction.publicId,
        tx,
      );

      const result = this.toResult(
        transaction,
        source.publicId,
        destination.accountNumber,
        destinationDisplayName,
        input.amount,
        false,
      );

      // Deferred settlement is written to the outbox in this same
      // transaction, so it survives a restart right after the commit.
      if (this.settlement.requiresDeferredSettlement(destination.accountNumber)) {
        await this.outbox.enqueue(
          {
            type: OutboxEventType.SETTLEMENT_REQUESTED,
            payload: {
              transactionPublicId: transaction.publicId,
              destinationAccountNumber: destination.accountNumber,
            },
            delayMs: this.settlementConfig.delayMs,
          },
          tx,
        );
        return { ...result, status: TransferStatus.PENDING_SETTLEMENT };
      }
      return result;
    });

    this.publishIfCommitted(result);
    return this.afterCommit(result);
  }

  /**
   * User-to-user transfers settle in the request and return COMPLETED.
   * Transfers to `99999999-9` already have a `settlement.requested` outbox
   * row (written with the transfer); the outbox worker settles them after
   * the delay and posts the system reversal when settlement fails.
   */
  private async afterCommit(
    result: TransferFundsResult,
  ): Promise<TransferFundsResult> {
    if (result.status !== TransferStatus.COMPLETED) {
      return result;
    }
    await this.settlement.settle({
      transactionPublicId: result.transaction.publicId,
      destinationAccountNumber: result.destinationAccountNumber,
    });
    return result;
  }

  /** USER accounts show the owner's name; the test account a fixed label. */
  private async destinationDisplayName(
    destination: Account,
    tx: TransactionContext,
  ): Promise<string> {
    if (destination.type === AccountType.FAILURE_SIMULATION) {
      return SIMULATED_FAILURE_DISPLAY_NAME;
    }
    if (destination.type !== AccountType.USER || !destination.userId) {
      return '';
    }
    const name = await this.userNames.findNameByUserId(destination.userId, tx);
    return name ? toDisplayName(name) : '';
  }

  private async loadReplay(
    transactionPublicId: string,
    input: TransferFundsInput,
    tx: TransactionContext,
  ): Promise<TransferFundsResult> {
    const transaction = await this.ledger.findByPublicId(
      transactionPublicId,
      tx,
    );
    const source = await this.accounts.findByUserId(input.userId, tx);
    if (!transaction || !source) {
      throw new AccountNotFoundError();
    }
    const destinationDisplayName = displayNameFromMetadata(
      transaction.metadata,
      'destinationDisplayName',
    );
    const replayed = this.toResult(
      transaction,
      source.publicId,
      input.destinationAccountNumber,
      destinationDisplayName,
      input.amount,
      true,
    );
    const existing = await this.ledger.findCompensationOf(
      transaction.publicId,
      tx,
    );
    if (existing?.type !== TransactionType.REVERSAL) {
      // Still waiting for the outbox worker: report the current status.
      // Nothing is rescheduled; the outbox row already guarantees it.
      return this.settlement.requiresDeferredSettlement(
        input.destinationAccountNumber,
      ) && !existing
        ? { ...replayed, status: TransferStatus.PENDING_SETTLEMENT }
        : replayed;
    }
    const sourceEntry = existing.entries.find(
      (entry) => entry.accountPublicId === source.publicId,
    );
    if (!sourceEntry) {
      throw new Error('Reversal is missing the source ledger entry');
    }
    return {
      ...replayed,
      status: TransferStatus.REVERSED,
      reversal: {
        transaction: existing,
        reason: CompensationReason.INCONSISTENCY,
        sourceBalanceAfter: sourceEntry.balanceAfter,
      },
    };
  }

  private toResult(
    transaction: Transaction,
    sourceAccountPublicId: string,
    destinationAccountNumber: string,
    destinationDisplayName: string,
    amount: bigint,
    replayed: boolean,
  ): TransferFundsResult {
    const sourceEntry = transaction.entries.find(
      (entry) => entry.accountPublicId === sourceAccountPublicId,
    );
    if (!sourceEntry) {
      throw new Error('Transfer is missing the source ledger entry');
    }

    return {
      status: TransferStatus.COMPLETED,
      transaction,
      sourceAccountPublicId,
      sourceBalanceAfter: sourceEntry.balanceAfter,
      destinationAccountNumber,
      destinationDisplayName,
      amount,
      replayed,
    };
  }

  private publishIfCommitted(result: TransferFundsResult): void {
    if (result.replayed) {
      return;
    }
    const sourceDisplayName = displayNameFromMetadata(
      result.transaction.metadata,
      'sourceDisplayName',
    );
    for (const entry of result.transaction.entries) {
      const isSource = entry.accountPublicId === result.sourceAccountPublicId;
      this.accountEvents.publish({
        type: ACCOUNT_UPDATED_EVENT,
        accountPublicId: entry.accountPublicId,
        transactionPublicId: result.transaction.publicId,
        transactionType: TransactionType.TRANSFER,
        amount: amountToCentsNumber(entry.amount),
        counterpartyName: isSource
          ? result.destinationDisplayName
          : sourceDisplayName,
      });
    }
  }
}

const displayNameFromMetadata = (
  metadata: Record<string, unknown> | null,
  key: string,
): string => {
  const value = metadata?.[key];
  return typeof value === 'string' ? value : '';
};
