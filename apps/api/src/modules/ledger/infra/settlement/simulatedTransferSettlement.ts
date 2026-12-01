import { Injectable } from '@nestjs/common';
import { SettlementFailedError } from '@/modules/ledger/domain/errors/settlementFailedError.js';
import {
  type SettleTransferInput,
  TransferSettlement,
} from '@/modules/ledger/domain/ports/transferSettlement.js';
import { SIMULATED_FAILURE_ACCOUNT_NUMBER } from '@/modules/ledger/domain/simulatedFailureAccount.js';

/**
 * Internal transfers settle as soon as they commit. Transfers to the reserved
 * account `99999999-9` are settled later and always fail, simulating an
 * inconsistency downstream.
 */
@Injectable()
export class SimulatedTransferSettlement extends TransferSettlement {
  requiresDeferredSettlement(destinationAccountNumber: string): boolean {
    return destinationAccountNumber === SIMULATED_FAILURE_ACCOUNT_NUMBER;
  }

  async settle(input: SettleTransferInput): Promise<void> {
    if (input.destinationAccountNumber === SIMULATED_FAILURE_ACCOUNT_NUMBER) {
      throw new SettlementFailedError();
    }
  }
}
