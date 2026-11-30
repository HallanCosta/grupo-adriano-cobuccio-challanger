import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { TransactionContext } from '@/shared/application/ports/unitOfWork.js';
import {
  type Database,
  type DatabaseTransaction,
  toDatabaseTransaction,
} from '@/shared/infra/database/database.js';
import { users } from '@/shared/infra/database/schema.js';
import { UserNameDirectory } from '@/modules/ledger/domain/ports/userNameDirectory.js';

@Injectable()
export class DrizzleUserNameDirectory extends UserNameDirectory {
  constructor(@InjectDrizzle() private readonly db: Database) {
    super();
  }

  async findNameByUserId(
    userId: string,
    tx?: TransactionContext,
  ): Promise<string | null> {
    const conn: Database | DatabaseTransaction = tx
      ? toDatabaseTransaction(tx)
      : this.db;
    const rows = await conn
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return rows[0]?.name ?? null;
  }
}
