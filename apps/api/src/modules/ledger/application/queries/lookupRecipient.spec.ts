
import { randomUUIDv7, randomUUID } from 'node:crypto';
import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import { AccountNotFoundError } from '@/modules/ledger/domain/errors/accountNotFoundError.js';
import { SelfTransferError } from '@/modules/ledger/domain/errors/selfTransferError.js';
import { AccountRepository } from '@/modules/ledger/domain/ports/accountRepository.js';
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';
import { LookupRecipient } from './lookupRecipient.js';

class FakeAccountRepository extends AccountRepository {
  accounts: Account[] = [];

  async openUserAccount(): Promise<Account> {
    throw new Error('not implemented');
  }
  async openSystemAccount(): Promise<Account> {
    throw new Error('not implemented');
  }
  async findByPublicId(publicId: string): Promise<Account | null> {
    return this.accounts.find((account) => account.publicId === publicId) ?? null;
  }
  async findByType(type: AccountType): Promise<Account | null> {
    return this.accounts.find((account) => account.type === type) ?? null;
  }
  async findByUserId(userId: string): Promise<Account | null> {
    return this.accounts.find((account) => account.userId === userId) ?? null;
  }
  async findByAccountNumber(accountNumber: string): Promise<Account | null> {
    return (
      this.accounts.find((account) => account.accountNumber === accountNumber) ??
      null
    );
  }
  async getBalance(): Promise<bigint> {
    return 0n;
  }
  async lockByPublicIds(): Promise<Account[]> {
    throw new Error('not implemented');
  }
}

class FakeUserNameDirectory extends UserNameDirectory {
  names = new Map<string, string>();

  async findNameByUserId(userId: string): Promise<string | null> {
    return this.names.get(userId) ?? null;
  }
}

describe('LookupRecipient', () => {
  const senderId = randomUUID();
  const recipientId = randomUUID();
  let accounts: FakeAccountRepository;
  let userNames: FakeUserNameDirectory;
  let lookup: LookupRecipient;
  let sender: Account;
  let recipient: Account;

  beforeEach(() => {
    accounts = new FakeAccountRepository();
    userNames = new FakeUserNameDirectory();
    sender = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: senderId,
      type: AccountType.USER,
      accountNumber: '10000000-8',
      createdAt: new Date(),
    };
    recipient = {
      publicId: `acc_${randomUUIDv7()}`,
      userId: recipientId,
      type: AccountType.USER,
      accountNumber: '10000001-7',
      createdAt: new Date(),
    };
    accounts.accounts.push(sender, recipient);
    userNames.names.set(senderId, 'Hállan Costa');
    userNames.names.set(recipientId, 'Maria Silva');
    lookup = new LookupRecipient(accounts, userNames);
  });

  it('returns the destination account number and a display name', async () => {
    await expect(
      lookup.execute({ userId: senderId, accountNumber: '10000001-7' }),
    ).resolves.toEqual({
      accountNumber: '10000001-7',
      displayName: 'Maria Silva',
    });
  });

  it('rejects a lookup of the sender account', async () => {
    await expect(
      lookup.execute({ userId: senderId, accountNumber: '10000000-8' }),
    ).rejects.toBeInstanceOf(SelfTransferError);
  });

  it('rejects an unknown account number', async () => {
    await expect(
      lookup.execute({ userId: senderId, accountNumber: '10000002-6' }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
  });

  it('hides system accounts as not found', async () => {
    accounts.accounts.push({
      publicId: `acc_${randomUUIDv7()}`,
      userId: null,
      type: AccountType.EXTERNAL_CASH,
      accountNumber: '10000003-5',
      createdAt: new Date(),
    });

    await expect(
      lookup.execute({ userId: senderId, accountNumber: '10000003-5' }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
  });

  it('names the simulated failure account as a test account', async () => {
    accounts.accounts.push({
      publicId: `acc_${randomUUIDv7()}`,
      userId: null,
      type: AccountType.FAILURE_SIMULATION,
      accountNumber: '99999999-9',
      createdAt: new Date(),
    });

    await expect(
      lookup.execute({ userId: senderId, accountNumber: '99999999-9' }),
    ).resolves.toEqual({
      accountNumber: '99999999-9',
      displayName: 'Conta de teste (falha simulada)',
    });
  });
});
