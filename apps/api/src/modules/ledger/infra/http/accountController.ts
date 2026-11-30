import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
} from '@nestjs/common';
import type { AuthenticatedUser } from '@/modules/auth/infra/http/authenticatedRequest.js';
import { CurrentUser } from '@/modules/auth/infra/http/currentUser.js';
import {
  DepositFunds,
  type DepositFundsResult,
} from '@/modules/ledger/application/commands/depositFunds.js';
import { GetAccount } from '@/modules/ledger/application/queries/getAccount.js';
import { isDepositMethod } from '@/modules/ledger/domain/depositMethod.js';
import { toCentsNumber } from './cents.js';
import { parseIdempotencyKey } from './parseIdempotencyKey.js';
import {
  type DepositRequest,
  depositRequestSchema,
} from './requests/depositRequest.js';

export type DepositResponse = {
  id: string;
  type: 'DEPOSIT';
  amount: number;
  method: string;
  balanceAfter: number;
  entryId: string;
  createdAt: string;
};

export type AccountTransactionResponse = {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  method?: string;
  counterpartyName?: string;
  counterpartyAccountNumber?: string;
  originalType?: string;
  reversalOf?: string;
  reversed: boolean;
  reversible: boolean;
  createdAt: string;
};

export type AccountResponse = {
  accountId: string;
  accountNumber: string;
  balance: number;
  transactions: AccountTransactionResponse[];
};

@Controller('accounts')
export class AccountController {
  constructor(
    @Inject(DepositFunds) private readonly depositFunds: DepositFunds,
    @Inject(GetAccount) private readonly getAccount: GetAccount,
  ) {}

  @Get('me')
  async me(@CurrentUser() current: AuthenticatedUser): Promise<AccountResponse> {
    const account = await this.getAccount.execute(current.id);

    return {
      accountId: account.accountPublicId,
      accountNumber: account.accountNumber,
      balance: toCentsNumber(account.balance),
      transactions: account.movements.map((movement) => {
        const method = isDepositMethod(movement.metadata?.method)
          ? movement.metadata.method
          : undefined;
        const counterparty = counterpartyFrom(movement);
        const originalType = metadataString(movement.metadata, 'originalType');
        return {
          id: movement.transactionPublicId,
          type: movement.type,
          amount: toCentsNumber(movement.amount),
          balanceAfter: toCentsNumber(movement.balanceAfter),
          ...(method ? { method } : {}),
          ...(counterparty.counterpartyName
            ? { counterpartyName: counterparty.counterpartyName }
            : {}),
          ...(counterparty.counterpartyAccountNumber
            ? {
                counterpartyAccountNumber:
                  counterparty.counterpartyAccountNumber,
              }
            : {}),
          ...(originalType ? { originalType } : {}),
          ...(movement.reversalOf ? { reversalOf: movement.reversalOf } : {}),
          reversed: movement.reversed,
          reversible: isReversibleMovement(movement),
          createdAt: movement.createdAt.toISOString(),
        };
      }),
    };
  }

  @Post('me/deposits')
  @HttpCode(HttpStatus.CREATED)
  async deposit(
    @CurrentUser() current: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Body({ schema: depositRequestSchema }) body: DepositRequest,
  ): Promise<DepositResponse> {
    const result = await this.depositFunds.execute({
      userId: current.id,
      amount: BigInt(body.amount),
      method: body.method,
      idempotencyKey: parseIdempotencyKey(idempotencyKeyHeader),
    });

    return toDepositResponse(result);
  }
}

const toDepositResponse = (result: DepositFundsResult): DepositResponse => {
  const entry = result.transaction.entries.find(
    (item) => item.accountPublicId === result.accountPublicId,
  );
  if (!entry) {
    throw new Error('Deposit is missing the account ledger entry');
  }

  return {
    id: result.transaction.publicId,
    type: 'DEPOSIT',
    amount: toCentsNumber(entry.amount),
    method: result.method,
    balanceAfter: toCentsNumber(result.accountBalanceAfter),
    entryId: entry.publicId,
    createdAt: result.transaction.createdAt.toISOString(),
  };
};

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const counterpartyFrom = (movement: {
  type: string;
  amount: bigint;
  metadata: Record<string, unknown> | null;
}): { counterpartyName?: string; counterpartyAccountNumber?: string } => {
  if (movement.type === 'TRANSFER') {
    const outgoing = movement.amount < 0n;
    return {
      counterpartyName: metadataString(
        movement.metadata,
        outgoing ? 'destinationDisplayName' : 'sourceDisplayName',
      ),
      counterpartyAccountNumber: metadataString(
        movement.metadata,
        outgoing ? 'destinationAccountNumber' : 'sourceAccountNumber',
      ),
    };
  }
  if (movement.type === 'REVERSAL') {
    // Opposite of the original transfer signs: money returning to the
    // sender still names the original destination.
    const returningToSender = movement.amount > 0n;
    return {
      counterpartyName: metadataString(
        movement.metadata,
        returningToSender ? 'destinationDisplayName' : 'sourceDisplayName',
      ),
      counterpartyAccountNumber: metadataString(
        movement.metadata,
        returningToSender
          ? 'destinationAccountNumber'
          : 'sourceAccountNumber',
      ),
    };
  }
  return {};
};

const isReversibleMovement = (movement: {
  type: string;
  amount: bigint;
  reversed: boolean;
}): boolean => {
  if (movement.reversed) {
    return false;
  }
  if (movement.type === 'DEPOSIT') {
    return movement.amount > 0n;
  }
  if (movement.type === 'TRANSFER') {
    return movement.amount > 0n;
  }
  return false;
};
