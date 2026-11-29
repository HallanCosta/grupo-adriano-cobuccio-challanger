import { UnbalancedTransactionError } from './errors/unbalancedTransactionError.js';
import { requireBalancedPostings } from './posting.js';

const pair = (
  left: { accountPublicId: string; amount: bigint },
  right: { accountPublicId: string; amount: bigint },
) => [left, right];

describe('requireBalancedPostings', () => {
  it('accepts two postings on different accounts that sum to zero', () => {
    expect(() =>
      requireBalancedPostings(
        pair(
          { accountPublicId: 'acc_a', amount: 100n },
          { accountPublicId: 'acc_b', amount: -100n },
        ),
      ),
    ).not.toThrow();
  });

  it('rejects a single posting, three postings, or an empty list', () => {
    expect(() =>
      requireBalancedPostings([{ accountPublicId: 'acc_a', amount: 100n }]),
    ).toThrow(UnbalancedTransactionError);
    expect(() =>
      requireBalancedPostings(
        pair(
          { accountPublicId: 'acc_a', amount: 50n },
          { accountPublicId: 'acc_b', amount: -50n },
        ).concat([{ accountPublicId: 'acc_c', amount: 0n }]),
      ),
    ).toThrow(UnbalancedTransactionError);
    expect(() => requireBalancedPostings([])).toThrow(
      UnbalancedTransactionError,
    );
  });

  it('rejects postings on the same account, a non-zero sum, or a zero amount', () => {
    expect(() =>
      requireBalancedPostings(
        pair(
          { accountPublicId: 'acc_a', amount: 100n },
          { accountPublicId: 'acc_a', amount: -100n },
        ),
      ),
    ).toThrow(UnbalancedTransactionError);
    expect(() =>
      requireBalancedPostings(
        pair(
          { accountPublicId: 'acc_a', amount: 100n },
          { accountPublicId: 'acc_b', amount: -50n },
        ),
      ),
    ).toThrow(UnbalancedTransactionError);
    expect(() =>
      requireBalancedPostings(
        pair(
          { accountPublicId: 'acc_a', amount: 0n },
          { accountPublicId: 'acc_b', amount: 0n },
        ),
      ),
    ).toThrow(UnbalancedTransactionError);
  });
});
