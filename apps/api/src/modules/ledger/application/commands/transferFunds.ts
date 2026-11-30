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
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';

export type TransferFundsInput = {
  userId: string;
  destinationAccountNumber: string;
  amount: bigint;
  idempotencyKey: string;
};

export type TransferFundsResult = {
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
      if (
        !destination ||
        destination.type !== AccountType.USER ||
        !destination.userId
      ) {
        throw new AccountNotFoundError();
      }

      const [destinationName, sourceName] = await Promise.all([
        this.userNames.findNameByUserId(destination.userId, tx),
        source.userId
          ? this.userNames.findNameByUserId(source.userId, tx)
          : Promise.resolve(null),
      ]);
      const destinationDisplayName = destinationName
        ? toDisplayName(destinationName)
        : '';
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

      return this.toResult(
        transaction,
        source.publicId,
        destination.accountNumber,
        destinationDisplayName,
        input.amount,
        false,
      );
    });

    this.publishIfCommitted(result);
    return result;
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
    return this.toResult(
      transaction,
      source.publicId,
      input.destinationAccountNumber,
      destinationDisplayName,
      input.amount,
      true,
    );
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
