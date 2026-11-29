import { Module } from '@nestjs/common';
import { DepositFunds } from './application/commands/depositFunds.js';
import { GetAccount } from './application/queries/getAccount.js';
import { AccountRepository } from './domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from './domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from './domain/ports/ledgerRepository.js';
import { AccountController } from './infra/http/accountController.js';
import { DrizzleAccountRepository } from './infra/persistence/drizzleAccountRepository.js';
import { DrizzleIdempotencyKeyRepository } from './infra/persistence/drizzleIdempotencyKeyRepository.js';
import { DrizzleLedgerRepository } from './infra/persistence/drizzleLedgerRepository.js';

@Module({
  controllers: [AccountController],
  providers: [
    DepositFunds,
    GetAccount,
    { provide: AccountRepository, useClass: DrizzleAccountRepository },
    { provide: LedgerRepository, useClass: DrizzleLedgerRepository },
    {
      provide: IdempotencyKeyRepository,
      useClass: DrizzleIdempotencyKeyRepository,
    },
  ],
  exports: [AccountRepository, LedgerRepository],
})
export class LedgerModule {}
