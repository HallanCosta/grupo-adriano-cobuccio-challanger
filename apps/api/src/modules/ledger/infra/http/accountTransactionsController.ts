import { Controller, Get, Inject, Query } from '@nestjs/common';
import type { AuthenticatedUser } from '@/modules/auth/infra/http/authenticatedRequest.js';
import { CurrentUser } from '@/modules/auth/infra/http/currentUser.js';
import { ListAccountTransactions } from '@/modules/ledger/application/queries/listAccountTransactions.js';
import { decodeMovementCursor } from '@/modules/ledger/domain/movementCursor.js';
import {
  toAccountTransactionResponse,
  type AccountTransactionResponse,
} from './accountTransactionResponse.js';
import {
  type ListTransactionsQuery,
  listTransactionsQuerySchema,
} from './requests/listTransactionsRequest.js';

export type AccountTransactionsPageResponse = {
  transactions: AccountTransactionResponse[];
  nextCursor: string | null;
};

@Controller('accounts')
export class AccountTransactionsController {
  constructor(
    @Inject(ListAccountTransactions)
    private readonly listAccountTransactions: ListAccountTransactions,
  ) {}

  @Get('me/transactions')
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query({ schema: listTransactionsQuerySchema }) query: ListTransactionsQuery,
  ): Promise<AccountTransactionsPageResponse> {
    const cursor = query.cursor ? decodeMovementCursor(query.cursor) : undefined;
    const result = await this.listAccountTransactions.execute({
      userId: current.id,
      limit: query.limit,
      cursor: cursor ?? undefined,
    });

    return {
      transactions: result.movements.map(toAccountTransactionResponse),
      nextCursor: result.nextCursor,
    };
  }
}
