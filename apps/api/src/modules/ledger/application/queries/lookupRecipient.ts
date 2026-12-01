import { Inject, Injectable } from '@nestjs/common';
import { toDisplayName } from '@/modules/ledger/domain/displayName.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { SelfTransferError } from '@/modules/ledger/domain/errors/selfTransferError.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';
import { SIMULATED_FAILURE_DISPLAY_NAME } from '@/modules/ledger/domain/simulatedFailureAccount.js';

export type LookupRecipientInput = {
  userId: string;
  accountNumber: string;
};

export type LookupRecipientResult = {
  accountNumber: string;
  displayName: string;
};

@Injectable()
export class LookupRecipient {
  constructor(
    @Inject(AccountRepository) private readonly accounts: AccountRepository,
    @Inject(UserNameDirectory)
    private readonly userNames: UserNameDirectory,
  ) {}

  async execute(input: LookupRecipientInput): Promise<LookupRecipientResult> {
    const source = await this.accounts.findByUserId(input.userId);
    if (!source) {
      throw new AccountNotFoundError();
    }
    if (source.accountNumber === input.accountNumber) {
      throw new SelfTransferError();
    }

    const destination = await this.accounts.findByAccountNumber(
      input.accountNumber,
    );
    if (destination?.type === AccountType.FAILURE_SIMULATION) {
      return {
        accountNumber: destination.accountNumber,
        displayName: SIMULATED_FAILURE_DISPLAY_NAME,
      };
    }
    if (!destination || destination.type !== AccountType.USER || !destination.userId) {
      throw new AccountNotFoundError();
    }

    const fullName = await this.userNames.findNameByUserId(destination.userId);
    const displayName = fullName ? toDisplayName(fullName) : '';
    if (!displayName) {
      throw new AccountNotFoundError();
    }

    return {
      accountNumber: destination.accountNumber,
      displayName,
    };
  }
}
