import { Module } from '@nestjs/common';
import { AccountRepository } from './domain/ports/accountRepository.js';
import { LedgerRepository } from './domain/ports/ledgerRepository.js';
import { DrizzleAccountRepository } from './infra/persistence/drizzleAccountRepository.js';
import { DrizzleLedgerRepository } from './infra/persistence/drizzleLedgerRepository.js';

@Module({
  providers: [
    { provide: AccountRepository, useClass: DrizzleAccountRepository },
    { provide: LedgerRepository, useClass: DrizzleLedgerRepository },
  ],
  exports: [AccountRepository, LedgerRepository],
})
export class LedgerModule {}
