import { Inject, Injectable } from '@nestjs/common';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import type { AccountUpdatedEvent } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { reversalAccountEvents } from './reversalAccountEvents.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AlreadyReversedError } from '@/modules/ledger/domain/errors/alreadyReversedError.js';
import { ReversalNotAllowedError } from '@/modules/ledger/domain/errors/reversalNotAllowedError.js';
import { ReversalNotSupportedError } from '@/modules/ledger/domain/errors/reversalNotSupportedError.js';
import { TransactionNotFoundError } from '@/modules/ledger/domain/errors/transactionNotFoundError.js';
import { hashReversalRequest } from '@/modules/ledger/domain/idempotency.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from '@/modules/ledger/domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import {
  isReversibleTransactionType,
  TransactionType,
  type ReversibleTransactionType,
} from '@/modules/ledger/domain/transactionType.js';

export type ReverseTransactionInput = {
  userId: string;
  transactionPublicId: string;
  idempotencyKey: string;
};

export type ReverseTransactionResult = {
  transaction: Transaction;
  accountPublicId: string;
  accountBalanceAfter: bigint;
  amount: bigint;
  originalPublicId: string;
  originalType: ReversibleTransactionType;
  replayed: boolean;
};

@Injectable()
export class ReverseTransaction {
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
    input: ReverseTransactionInput,
  ): Promise<ReverseTransactionResult> {
    const requestHash = hashReversalRequest(input.transactionPublicId);

    const committed = await this.unitOfWork.run(async (tx) => {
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
          result: await this.loadReplay(reserved.transactionPublicId, input, tx),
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
      if (!isReversibleTransactionType(original.type)) {
        throw new ReversalNotSupportedError();
      }

      const existingReversal = await this.ledger.findReversalOf(
        original.publicId,
        tx,
      );
      if (existingReversal) {
        throw new AlreadyReversedError();
      }

      const involved = await this.resolveInvolvedAccounts(original, tx);
      if (involved.initiator.userId !== input.userId) {
        throw new ReversalNotAllowedError();
      }

      await this.accounts.lockByPublicIds(
        involved.accounts.map((account) => account.publicId),
        tx,
      );

      // Transfer reversals may drive the recipient (who initiates them)
      // below zero when they already spent the amount. Negative balances
      // are already a valid ledger state: a deposit adds to a negative
      // saldo, and a deposit reversal may itself go negative.
      const transaction = await this.ledger.post(
        {
          type: TransactionType.REVERSAL,
          reversalOf: original.publicId,
          metadata: reversalMetadata(original),
          postings: original.entries.map((entry) => ({
            accountPublicId: entry.accountPublicId,
            amount: -entry.amount,
          })),
        },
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
        events: reversalAccountEvents(
          transaction,
          involved.accounts,
          original.type,
        ),
      };
    });

    this.publishIfCommitted(committed.events);
    return committed.result;
  }

  private async loadReplay(
    transactionPublicId: string,
    input: ReverseTransactionInput,
    tx: TransactionContext,
  ): Promise<ReverseTransactionResult> {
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
    if (!original || !isReversibleTransactionType(original.type)) {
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

    const destinationEntry = original.entries.find((entry) => entry.amount > 0n);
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
    originalType: ReversibleTransactionType,
    replayed: boolean,
  ): ReverseTransactionResult {
    const accountEntry = transaction.entries.find(
      (entry) => entry.accountPublicId === accountPublicId,
    );
    if (!accountEntry) {
      throw new Error('Reversal is missing the account ledger entry');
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

const absoluteAmount = (amount: bigint): bigint =>
  amount < 0n ? -amount : amount;

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const reversalMetadata = (
  original: Transaction,
): Record<string, unknown> => {
  const metadata: Record<string, unknown> = {
    originalType: original.type,
    originalTransactionPublicId: original.publicId,
  };
  const method = metadataString(original.metadata, 'method');
  if (method) {
    metadata.method = method;
  }
  for (const key of [
    'sourceAccountNumber',
    'destinationAccountNumber',
    'sourceDisplayName',
    'destinationDisplayName',
  ]) {
    const value = metadataString(original.metadata, key);
    if (value) {
      metadata[key] = value;
    }
  }
  return metadata;
};
