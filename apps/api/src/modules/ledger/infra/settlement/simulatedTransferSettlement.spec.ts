import { SettlementFailedError } from '@/modules/ledger/domain/errors/settlementFailedError.js';
import { SIMULATED_FAILURE_ACCOUNT_NUMBER } from '@/modules/ledger/domain/simulatedFailureAccount.js';
import { SimulatedTransferSettlement } from './simulatedTransferSettlement.js';

describe('SimulatedTransferSettlement', () => {
  const settlement = new SimulatedTransferSettlement();

  it('settles transfers between user accounts', async () => {
    await expect(
      settlement.settle({
        transactionPublicId: 'txn_1',
        destinationAccountNumber: '10000001-7',
      }),
    ).resolves.toBeUndefined();
  });

  it('defers settlement only for the simulated failure account', () => {
    expect(settlement.requiresDeferredSettlement(SIMULATED_FAILURE_ACCOUNT_NUMBER)).toBe(
      true,
    );
    expect(settlement.requiresDeferredSettlement('10000001-7')).toBe(false);
  });

  it('always fails for the simulated failure account', async () => {
    await expect(
      settlement.settle({
        transactionPublicId: 'txn_2',
        destinationAccountNumber: SIMULATED_FAILURE_ACCOUNT_NUMBER,
      }),
    ).rejects.toBeInstanceOf(SettlementFailedError);
  });
});
