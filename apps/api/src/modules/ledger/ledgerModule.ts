import { Module } from '@nestjs/common';
import { MetricsModule } from '@/metrics/metricsModule.js';
import { DepositFunds } from './application/commands/depositFunds.js';
import { TransferFunds } from './application/commands/transferFunds.js';
import { ReverseTransaction } from './application/commands/reverseTransaction.js';
import { GetAccount } from './application/queries/getAccount.js';
import { ListAccountTransactions } from './application/queries/listAccountTransactions.js';
import { LookupRecipient } from './application/queries/lookupRecipient.js';
import { AccountEventPublisher } from './domain/ports/accountEventPublisher.js';
import { AccountRepository } from './domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from './domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from './domain/ports/ledgerRepository.js';
import { UserNameDirectory } from './domain/ports/userNameDirectory.js';
import { InProcessAccountEventPublisher } from './infra/events/inProcessAccountEventPublisher.js';
import { AccountController } from './infra/http/accountController.js';
import { AccountTransactionsController } from './infra/http/accountTransactionsController.js';
import { AccountEventsController } from './infra/http/accountEventsController.js';
import { TransferController } from './infra/http/transferController.js';
import { ReversalController } from './infra/http/reversalController.js';
import { DrizzleAccountRepository } from './infra/persistence/drizzleAccountRepository.js';
import { DrizzleIdempotencyKeyRepository } from './infra/persistence/drizzleIdempotencyKeyRepository.js';
import { DrizzleLedgerRepository } from './infra/persistence/drizzleLedgerRepository.js';
import { DrizzleUserNameDirectory } from './infra/persistence/drizzleUserNameDirectory.js';

@Module({
  imports: [MetricsModule],
  controllers: [
    AccountController,
    AccountTransactionsController,
    AccountEventsController,
    TransferController,
    ReversalController,
  ],
  providers: [
    DepositFunds,
    TransferFunds,
    ReverseTransaction,
    GetAccount,
    ListAccountTransactions,
    LookupRecipient,
    { provide: AccountRepository, useClass: DrizzleAccountRepository },
    { provide: LedgerRepository, useClass: DrizzleLedgerRepository },
    {
      provide: IdempotencyKeyRepository,
      useClass: DrizzleIdempotencyKeyRepository,
    },
    { provide: UserNameDirectory, useClass: DrizzleUserNameDirectory },
    {
      provide: AccountEventPublisher,
      useClass: InProcessAccountEventPublisher,
    },
  ],
  exports: [AccountRepository, LedgerRepository],
})
export class LedgerModule {}
