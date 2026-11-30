import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_ACCOUNT_TRANSACTIONS_PAGE_SIZE,
} from '@/modules/ledger/domain/accountMovements.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { encodeMovementCursor } from '@/modules/ledger/domain/movementCursor.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import {
  LedgerRepository,
  type AccountMovement,
  type AccountMovementCursor,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';

export type ListAccountTransactionsInput = {
  userId: string;
  limit?: number;
  cursor?: AccountMovementCursor;
};

export type ListAccountTransactionsResult = {
  movements: AccountMovement[];
  nextCursor: string | null;
};

@Injectable()
export class ListAccountTransactions {
  constructor(
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
  ) {}

  async execute(
    input: ListAccountTransactionsInput,
  ): Promise<ListAccountTransactionsResult> {
    const account = await this.accounts.findByUserId(input.userId);
    if (!account) {
      throw new AccountNotFoundError();
    }

    const page = await this.ledger.findPageForAccount(account.publicId, {
      limit: input.limit ?? DEFAULT_ACCOUNT_TRANSACTIONS_PAGE_SIZE,
      cursor: input.cursor,
    });

    return {
      movements: page.movements,
      nextCursor: page.nextCursor
        ? encodeMovementCursor(page.nextCursor)
        : null,
    };
  }
}
