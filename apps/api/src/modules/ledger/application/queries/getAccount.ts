import { Inject, Injectable } from '@nestjs/common';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import {
  LedgerRepository,
  type AccountMovement,
} from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { RECENT_ACCOUNT_TRANSACTIONS_LIMIT } from '@/modules/ledger/domain/accountMovements.js';

export type AccountView = {
  accountPublicId: string;
  accountNumber: string;
  balance: bigint;
  movements: AccountMovement[];
};

@Injectable()
export class GetAccount {
  constructor(
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(LedgerRepository) private readonly ledger: LedgerRepository,
  ) {}

  async execute(userId: string): Promise<AccountView> {
    const account = await this.accounts.findByUserId(userId);
    if (!account) {
      throw new AccountNotFoundError();
    }

    const [balance, movements] = await Promise.all([
      this.accounts.getBalance(account.publicId),
      this.ledger.findRecentForAccount(
        account.publicId,
        RECENT_ACCOUNT_TRANSACTIONS_LIMIT,
      ),
    ]);

    return {
      accountPublicId: account.publicId,
      accountNumber: account.accountNumber,
      balance,
      movements,
    };
  }
}
