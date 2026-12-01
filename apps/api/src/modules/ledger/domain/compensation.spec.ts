import {
  buildCompensation,
  buildCompensatingPostings,
} from './compensation.js';
import type { Transaction } from './transaction.js';

const original: Transaction = {
  publicId: 'txn_original',
  type: 'TRANSFER',
  metadata: {
    sourceAccountNumber: '10000000-8',
    destinationAccountNumber: '10000001-7',
    sourceDisplayName: 'Hállan Costa',
    destinationDisplayName: 'Maria Silva',
    ignored: 'x',
  },
  reversalOf: null,
  entries: [
    {
      publicId: 'le_1',
      transactionPublicId: 'txn_original',
      accountPublicId: 'acc_a',
      amount: -2_500n,
      balanceAfter: 7_500n,
      createdAt: new Date(),
    },
    {
      publicId: 'le_2',
      transactionPublicId: 'txn_original',
      accountPublicId: 'acc_b',
      amount: 2_500n,
      balanceAfter: 3_500n,
      createdAt: new Date(),
    },
  ],
  createdAt: new Date(),
};

describe('compensation', () => {
  it('builds the opposite posting of every original entry', () => {
    expect(buildCompensatingPostings(original)).toEqual([
      { accountPublicId: 'acc_a', amount: 2_500n },
      { accountPublicId: 'acc_b', amount: -2_500n },
    ]);
  });

  it('builds a REFUND as a user request', () => {
    const refund = buildCompensation(original, 'REFUND');

    expect(refund.type).toBe('REFUND');
    expect(refund.reversalOf).toBe('txn_original');
    expect(refund.metadata).toEqual({
      originalType: 'TRANSFER',
      originalTransactionPublicId: 'txn_original',
      reason: 'user_request',
      initiatedBy: 'user',
      sourceAccountNumber: '10000000-8',
      destinationAccountNumber: '10000001-7',
      sourceDisplayName: 'Hállan Costa',
      destinationDisplayName: 'Maria Silva',
    });
  });

  it('builds a REVERSAL as a system inconsistency with the same postings', () => {
    const reversal = buildCompensation(original, 'REVERSAL');

    expect(reversal.type).toBe('REVERSAL');
    expect(reversal.metadata).toMatchObject({
      reason: 'inconsistency',
      initiatedBy: 'system',
    });
    expect(reversal.postings).toEqual(
      buildCompensation(original, 'REFUND').postings,
    );
  });
});
