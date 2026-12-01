import { Inject, Injectable } from '@nestjs/common';
import {
  type TransactionContext,
  UnitOfWork,
} from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import type { AccountUpdatedEvent } from '@/modules/ledger/domain/accountUpdatedEvent.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AlreadyCompensatedError } from '@/modules/ledger/domain/errors/alreadyCompensatedError.js';
import { AlreadyRefundedError } from '@/modules/ledger/domain/errors/alreadyRefundedError.js';
import { ReversalNotSupportedError } from '@/modules/ledger/domain/errors/reversalNotSupportedError.js';
import { TransactionNotFoundError } from '@/modules/ledger/domain/errors/transactionNotFoundError.js';
import { AccountEventPublisher } from '@/modules/ledger/domain/ports/accountEventPublisher.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { LedgerRepository } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { buildCompensation } from '@/modules/ledger/domain/compensation.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import { TransactionType } from '@/modules/ledger/domain/transactionType.js';
import { compensationAccountEvents } from './compensationAccountEvents.js';

export type ReverseInconsistentTransferInput = {
  transactionPublicId: string;
};

export type ReverseInconsistentTransferResult = {
  reversal: Transaction;
  /** False when the reversal already existed (retry or replay). */
  created: boolean;
};

/**
 * A reversal that already exists is returned as is; a user refund that got
 * there first means there is nothing left to reverse.
 */
const existingReversal = (
  existing: Transaction,
): ReverseInconsistentTransferResult => {
  if (existing.type !== TransactionType.REVERSAL) {
    throw new AlreadyRefundedError();
  }
  return { reversal: existing, created: false };
};

/**
 * System reversal of a committed transfer that failed after commit
 * (simulated inconsistency). Runs in its own UnitOfWork, so the original
 * transfer stays in the history and the reversal posts opposite entries.
 * Idempotent: an existing reversal is returned instead of posting another.
 */
@Injectable()
export class ReverseInconsistentTransfer {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
    @Inject(AccountEventPublisher)
    private readonly accountEvents: AccountEventPublisher,
  ) {}

  async execute(
    input: ReverseInconsistentTransferInput,
  ): Promise<ReverseInconsistentTransferResult> {
    try {
      return await this.reverse(input);
    } catch (error) {
      // A concurrent compensation won the reversal_of unique index.
      if (error instanceof AlreadyCompensatedError) {
        const existing = await this.ledger.findCompensationOf(
          input.transactionPublicId,
        );
        if (existing) {
          return existingReversal(existing);
        }
      }
      throw error;
    }
  }

  private async reverse(
    input: ReverseInconsistentTransferInput,
  ): Promise<ReverseInconsistentTransferResult> {
    const committed = await this.unitOfWork.run(async (tx) => {
      const original = await this.ledger.findByPublicId(
        input.transactionPublicId,
        tx,
        { forUpdate: true },
      );
      if (!original) {
        throw new TransactionNotFoundError();
      }
      if (original.type !== TransactionType.TRANSFER) {
        throw new ReversalNotSupportedError();
      }

      const existing = await this.ledger.findCompensationOf(
        original.publicId,
        tx,
      );
      if (existing) {
        return {
          result: existingReversal(existing),
          events: [] as AccountUpdatedEvent[],
        };
      }

      const involved = await this.resolveAccounts(original, tx);
      await this.accounts.lockByPublicIds(
        involved.map((account) => account.publicId),
        tx,
      );

      const reversal = await this.ledger.post(
        buildCompensation(original, TransactionType.REVERSAL),
        tx,
      );

      return {
        result: { reversal, created: true },
        events: compensationAccountEvents(
          reversal,
          involved,
          TransactionType.TRANSFER,
        ),
      };
    });

    for (const event of committed.events) {
      this.accountEvents.publish(event);
    }
    return committed.result;
  }

  private async resolveAccounts(
    original: Transaction,
    tx: TransactionContext,
  ): Promise<Account[]> {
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
    return resolved;
  }
}
