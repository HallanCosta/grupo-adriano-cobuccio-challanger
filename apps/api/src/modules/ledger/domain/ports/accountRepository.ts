import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import type { Account } from '@/modules/ledger/domain/account.js';
import type { AccountType } from '@/modules/ledger/domain/accountType.js';

export abstract class AccountRepository {
  /** Opens the USER account of a user, with no ledger entries (balance 0). */
  abstract openUserAccount(
    userId: string,
    tx: TransactionContext,
  ): Promise<Account>;

  /**
   * Creates a system account (user_id null) or returns the one that already
   * exists. `accountNumber` reserves a fixed number instead of the sequence.
   */
  abstract openSystemAccount(
    type: AccountType,
    tx: TransactionContext,
    options?: { accountNumber?: string },
  ): Promise<Account>;

  abstract findByPublicId(
    publicId: string,
    tx?: TransactionContext,
  ): Promise<Account | null>;

  abstract findByType(
    type: AccountType,
    tx?: TransactionContext,
  ): Promise<Account | null>;

  abstract findByUserId(
    userId: string,
    tx?: TransactionContext,
  ): Promise<Account | null>;

  abstract findByAccountNumber(
    accountNumber: string,
    tx?: TransactionContext,
  ): Promise<Account | null>;

  /**
   * Latest `balance_after` of the account, or 0 when it has no entries.
   * Throws if the account does not exist.
   */
  abstract getBalance(
    accountPublicId: string,
    tx?: TransactionContext,
  ): Promise<bigint>;

  /**
   * Locks the given accounts with `SELECT … FOR UPDATE` in a stable order
   * (by internal `id`) so concurrent postings cannot deadlock or compute
   * `balance_after` from a stale last entry.
   */
  abstract lockByPublicIds(
    publicIds: string[],
    tx: TransactionContext,
  ): Promise<Account[]>;
}
