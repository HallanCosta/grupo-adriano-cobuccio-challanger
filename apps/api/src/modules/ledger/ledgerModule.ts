import { Module } from '@nestjs/common';
import { MetricsModule } from '@/metrics/metricsModule.js';
import { DepositFunds } from './application/commands/depositFunds.js';
import { TransferFunds } from './application/commands/transferFunds.js';
import { ProcessOutboxEvents } from './application/commands/processOutboxEvents.js';
import { RefundTransaction } from './application/commands/refundTransaction.js';
import { ReverseInconsistentTransfer } from './application/commands/reverseInconsistentTransfer.js';
import { GetAccount } from './application/queries/getAccount.js';
import { ListAccountTransactions } from './application/queries/listAccountTransactions.js';
import { LookupRecipient } from './application/queries/lookupRecipient.js';
import { AccountEventPublisher } from './domain/ports/accountEventPublisher.js';
import { AccountRepository } from './domain/ports/accountRepository.js';
import { IdempotencyKeyRepository } from './domain/ports/idempotencyKeyRepository.js';
import { LedgerRepository } from './domain/ports/ledgerRepository.js';
import { SettlementScheduler } from './domain/ports/settlementScheduler.js';
import { TransferSettlement } from './domain/ports/transferSettlement.js';
import { OutboxRepository } from './domain/ports/outboxRepository.js';
import { UserNameDirectory } from './domain/ports/userNameDirectory.js';
import { InProcessAccountEventPublisher } from './infra/events/inProcessAccountEventPublisher.js';
import { AccountController } from './infra/http/accountController.js';
import { AccountTransactionsController } from './infra/http/accountTransactionsController.js';
import { AccountEventsController } from './infra/http/accountEventsController.js';
import { TransferController } from './infra/http/transferController.js';
import { RefundController } from './infra/http/refundController.js';
import { DrizzleAccountRepository } from './infra/persistence/drizzleAccountRepository.js';
import { DrizzleIdempotencyKeyRepository } from './infra/persistence/drizzleIdempotencyKeyRepository.js';
import { DrizzleLedgerRepository } from './infra/persistence/drizzleLedgerRepository.js';
import { DrizzleOutboxRepository } from './infra/persistence/drizzleOutboxRepository.js';
import { DrizzleUserNameDirectory } from './infra/persistence/drizzleUserNameDirectory.js';
import {
  OUTBOX_CONFIG,
  loadOutboxConfig,
} from './infra/outbox/outboxConfig.js';
import { OutboxWorker } from './infra/outbox/outboxWorker.js';
import { DelayedSettlementScheduler } from './infra/settlement/delayedSettlementScheduler.js';
import { SimulatedTransferSettlement } from './infra/settlement/simulatedTransferSettlement.js';
import {
  SETTLEMENT_CONFIG,
  loadSettlementConfig,
} from './infra/settlement/settlementConfig.js';

@Module({
  imports: [MetricsModule],
  controllers: [
    AccountController,
    AccountTransactionsController,
    AccountEventsController,
    TransferController,
    RefundController,
  ],
  providers: [
    DepositFunds,
    TransferFunds,
    RefundTransaction,
    ReverseInconsistentTransfer,
    ProcessOutboxEvents,
    OutboxWorker,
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
    { provide: TransferSettlement, useClass: SimulatedTransferSettlement },
    { provide: SettlementScheduler, useClass: DelayedSettlementScheduler },
    { provide: OutboxRepository, useClass: DrizzleOutboxRepository },
    { provide: OUTBOX_CONFIG, useFactory: () => loadOutboxConfig() },
    { provide: SETTLEMENT_CONFIG, useFactory: () => loadSettlementConfig() },
    {
      provide: AccountEventPublisher,
      useClass: InProcessAccountEventPublisher,
    },
  ],
  exports: [AccountRepository, LedgerRepository],
})
export class LedgerModule {}
