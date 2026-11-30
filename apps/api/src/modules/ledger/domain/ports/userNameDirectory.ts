import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';

/**
 * Read-only names of users, used to build a transfer recipient display
 * name. Lives in the ledger module so it does not depend on AuthModule.
 */
export abstract class UserNameDirectory {
  abstract findNameByUserId(
    userId: string,
    tx?: TransactionContext,
  ): Promise<string | null>;
}
