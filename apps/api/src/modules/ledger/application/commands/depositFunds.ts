import { Inject, Injectable } from '@nestjs/common';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import {
  ACCOUNT_UPDATED_EVENT,
  amountToCentsNumber,
} from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import type { DepositMethod } from '@/modules/ledger/domain/depositMethod.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { InsufficientSystemFundsError } from '@/modules/ledger/domain/errors/insufficientSystemFundsError.js';
import { hashDepositRequest } from '@/modules/ledger/domain/idempotency.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';

export type DepositFundsInput = {
  userId: string;
  amount: bigint;
  method: DepositMethod;
  idempotencyKey: string;
};

export type DepositFundsResult = {
  transaction: Transaction;
  accountPublicId: string;
  accountBalanceAfter: bigint;
  method: DepositMethod;
  replayed: boolean;
};

@Injectable()
export class DepositFunds {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(IdempotencyKeyRepository)
    private readonly idempotencyKeys: IdempotencyKeyRepository,
    @Inject(AccountEventPublisher)
    private readonly accountEvents: AccountEventPublisher,
  ) {}

  async execute(input: DepositFundsInput): Promise<DepositFundsResult> {
    if (input.amount <= 0n) {
      throw new Error('Deposit amount must be greater than zero');
    }

    const requestHash = hashDepositRequest(input.amount, input.method);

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

      const cash = await this.accounts.findByType(
        AccountType.EXTERNAL_CASH,
        tx,
      );
      const account = await this.accounts.findByUserId(input.userId, tx);
      if (!cash || !account) {
        throw new AccountNotFoundError();
      }

      await this.accounts.lockByPublicIds([cash.publicId, account.publicId], tx);

      const cashBalance = await this.accounts.getBalance(cash.publicId, tx);
      if (cashBalance < input.amount) {
        throw new InsufficientSystemFundsError();
      }

      const transaction = await this.ledger.post(
        {
          type: TransactionType.DEPOSIT,
          metadata: { method: input.method },
          postings: [
            { accountPublicId: cash.publicId, amount: -input.amount },
            { accountPublicId: account.publicId, amount: input.amount },
          ],
        },
        tx,
      );

      await this.idempotencyKeys.attachTransaction(
        reserved.id,
        transaction.publicId,
        tx,
      );

      return this.toResult(transaction, account.publicId, input.method, false);
    });

    this.publishIfCommitted(result);
    return result;
  }

  private async loadReplay(
    transactionPublicId: string,
    input: DepositFundsInput,
    tx: TransactionContext,
  ): Promise<DepositFundsResult> {
    const transaction = await this.ledger.findByPublicId(
      transactionPublicId,
      tx,
    );
    const account = await this.accounts.findByUserId(input.userId, tx);
    if (!transaction || !account) {
      throw new AccountNotFoundError();
    }
    return this.toResult(transaction, account.publicId, input.method, true);
  }

  private toResult(
    transaction: Transaction,
    accountPublicId: string,
    method: DepositMethod,
    replayed: boolean,
  ): DepositFundsResult {
    const accountEntry = transaction.entries.find(
      (entry) => entry.accountPublicId === accountPublicId,
    );
    if (!accountEntry) {
      throw new Error('Deposit is missing the account ledger entry');
    }

    return {
      transaction,
      accountPublicId,
      accountBalanceAfter: accountEntry.balanceAfter,
      method,
      replayed,
    };
  }

  private publishIfCommitted(result: DepositFundsResult): void {
    if (result.replayed) {
      return;
    }
    const accountEntry = result.transaction.entries.find(
      (entry) => entry.accountPublicId === result.accountPublicId,
    );
    if (!accountEntry) {
      throw new Error('Deposit is missing the account ledger entry');
    }
    this.accountEvents.publish({
      type: ACCOUNT_UPDATED_EVENT,
      accountPublicId: result.accountPublicId,
      transactionPublicId: result.transaction.publicId,
      transactionType: TransactionType.DEPOSIT,
      amount: amountToCentsNumber(accountEntry.amount),
      method: result.method,
    });
  }
}
