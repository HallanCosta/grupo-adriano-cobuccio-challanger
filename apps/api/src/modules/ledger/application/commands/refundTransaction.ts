import { Inject, Injectable } from '@nestjs/common';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import type { AccountUpdatedEvent } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { compensationAccountEvents } from './compensationAccountEvents.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AlreadyCompensatedError } from '@/modules/ledger/domain/errors/alreadyCompensatedError.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { AlreadyReversedError } from '@/modules/ledger/domain/errors/alreadyReversedError.js';
import { RefundNotAllowedError } from '@/modules/ledger/domain/errors/refundNotAllowedError.js';
import { RefundNotSupportedError } from '@/modules/ledger/domain/errors/refundNotSupportedError.js';
import { TransactionNotFoundError } from '@/modules/ledger/domain/errors/transactionNotFoundError.js';
import { buildCompensation } from '@/modules/ledger/domain/compensation.js';
import { hashRefundRequest } from '@/modules/ledger/domain/idempotency.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import {
  isCompensableTransactionType,
  TransactionType,
  type CompensableTransactionType,
} from '@/modules/ledger/domain/transactionType.js';

export type RefundTransactionInput = {
  userId: string;
  transactionPublicId: string;
  idempotencyKey: string;
};

export type RefundTransactionResult = {
  transaction: Transaction;
  accountPublicId: string;
  accountBalanceAfter: bigint;
  amount: bigint;
  originalPublicId: string;
  originalType: CompensableTransactionType;
  replayed: boolean;
};

@Injectable()
export class RefundTransaction {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(IdempotencyKeyRepository)
    private readonly idempotencyKeys: IdempotencyKeyRepository,
    @Inject(AccountEventPublisher)
    private readonly accountEvents: AccountEventPublisher,
  ) {}

  async execute(
    input: RefundTransactionInput,
  ): Promise<RefundTransactionResult> {
    const requestHash = hashRefundRequest(input.transactionPublicId);

    try {
      const committed = await this.run(input, requestHash);
      this.publishIfCommitted(committed.events);
      return committed.result;
    } catch (error) {
      // A concurrent refund or reversal won the unique link to the original.
      if (error instanceof AlreadyCompensatedError) {
        const existing = await this.ledger.findCompensationOf(
          input.transactionPublicId,
        );
        if (existing) {
          throw alreadyCompensated(existing);
        }
      }
      throw error;
    }
  }

  private async run(
    input: RefundTransactionInput,
    requestHash: string,
  ): Promise<{
    result: RefundTransactionResult;
    events: AccountUpdatedEvent[];
  }> {
    return this.unitOfWork.run(async (tx) => {
      const reserved = await this.idempotencyKeys.reserve(
        {
          userId: input.userId,
          key: input.idempotencyKey,
          requestHash,
        },
        tx,
      );

      if (reserved.outcome === 'replay') {
        return {
          result: await this.loadReplay(
            reserved.transactionPublicId,
            input,
            tx,
          ),
          events: [] as AccountUpdatedEvent[],
        };
      }

      const original = await this.ledger.findByPublicId(
        input.transactionPublicId,
        tx,
        { forUpdate: true },
      );
      if (!original) {
        throw new TransactionNotFoundError();
      }
      if (!isCompensableTransactionType(original.type)) {
        throw new RefundNotSupportedError();
      }

      const existing = await this.ledger.findCompensationOf(
        original.publicId,
        tx,
      );
      if (existing) {
        throw alreadyCompensated(existing);
      }

      const involved = await this.resolveInvolvedAccounts(original, tx);
      if (involved.initiator.userId !== input.userId) {
        throw new RefundNotAllowedError();
      }

      await this.accounts.lockByPublicIds(
        involved.accounts.map((account) => account.publicId),
        tx,
      );

      // Transfer refunds may drive the recipient (who initiates them)
      // below zero when they already spent the amount. Negative balances
      // are already a valid ledger state: a deposit adds to a negative
      // saldo, and a deposit refund may itself go negative.
      const transaction = await this.ledger.post(
        buildCompensation(original, TransactionType.REFUND),
        tx,
      );

      await this.idempotencyKeys.attachTransaction(
        reserved.id,
        transaction.publicId,
        tx,
      );

      return {
        result: this.toResult(
          transaction,
          involved.initiator.publicId,
          original.publicId,
          original.type,
          false,
        ),
        events: compensationAccountEvents(
          transaction,
          involved.accounts,
          original.type,
        ),
      };
    });
  }

  private async loadReplay(
    transactionPublicId: string,
    input: RefundTransactionInput,
    tx: TransactionContext,
  ): Promise<RefundTransactionResult> {
    const transaction = await this.ledger.findByPublicId(
      transactionPublicId,
      tx,
    );
    const account = await this.accounts.findByUserId(input.userId, tx);
    if (!transaction || !account || !transaction.reversalOf) {
      throw new AccountNotFoundError();
    }
    const original = await this.ledger.findByPublicId(
      transaction.reversalOf,
      tx,
    );
    if (!original || !isCompensableTransactionType(original.type)) {
      throw new TransactionNotFoundError();
    }
    return this.toResult(
      transaction,
      account.publicId,
      original.publicId,
      original.type,
      true,
    );
  }

  private async resolveInvolvedAccounts(
    original: Transaction,
    tx: TransactionContext,
  ): Promise<{ initiator: Account; accounts: Account[] }> {
    const resolved: Account[] = [];
    for (const entry of original.entries) {
      const account = await this.accounts.findByPublicId(
        entry.accountPublicId,
        tx,
      );
      if (!account) {
        throw new AccountNotFoundError();
      }
      resolved.push(account);
    }

    if (original.type === TransactionType.DEPOSIT) {
      const initiator = resolved.find(
        (account) => account.type === AccountType.USER,
      );
      if (!initiator?.userId) {
        throw new AccountNotFoundError();
      }
      return { initiator, accounts: resolved };
    }

    const destinationEntry = original.entries.find(
      (entry) => entry.amount > 0n,
    );
    if (!destinationEntry) {
      throw new Error('Transfer is missing the destination ledger entry');
    }
    const initiator = resolved.find(
      (account) => account.publicId === destinationEntry.accountPublicId,
    );
    if (!initiator?.userId || initiator.type !== AccountType.USER) {
      throw new AccountNotFoundError();
    }
    return { initiator, accounts: resolved };
  }

  private toResult(
    transaction: Transaction,
    accountPublicId: string,
    originalPublicId: string,
    originalType: CompensableTransactionType,
    replayed: boolean,
  ): RefundTransactionResult {
    const accountEntry = transaction.entries.find(
      (entry) => entry.accountPublicId === accountPublicId,
    );
    if (!accountEntry) {
      throw new Error('Refund is missing the account ledger entry');
    }

    return {
      transaction,
      accountPublicId,
      accountBalanceAfter: accountEntry.balanceAfter,
      amount: absoluteAmount(accountEntry.amount),
      originalPublicId,
      originalType,
      replayed,
    };
  }

  private publishIfCommitted(events: AccountUpdatedEvent[]): void {
    for (const event of events) {
      this.accountEvents.publish(event);
    }
  }
}

/** A refund of something already refunded or reversed by the system. */
const alreadyCompensated = (
  compensation: Transaction,
): AlreadyRefundedError | AlreadyReversedError =>
  compensation.type === TransactionType.REVERSAL
    ? new AlreadyReversedError()
    : new AlreadyRefundedError();

const absoluteAmount = (amount: bigint): bigint =>
  amount < 0n ? -amount : amount;
