import { UnbalancedTransactionError } from './errors/unbalancedTransactionError.js';

export type LedgerPosting = {
  accountPublicId: string;
  /** Signed integer cents. */
  amount: bigint;
};

/**
 * A valid transaction has exactly two postings, on two different accounts,
 * whose amounts are non-zero and sum to zero.
 */
export const requireBalancedPostings = (
  postings: LedgerPosting[],
): [LedgerPosting, LedgerPosting] => {
  const first = postings[0];
  const second = postings[1];
  if (
    postings.length !== 2 ||
    first === undefined ||
    second === undefined ||
    first.accountPublicId === second.accountPublicId ||
    first.amount + second.amount !== 0n ||
    first.amount === 0n
  ) {
    throw new UnbalancedTransactionError();
  }
  return [first, second];
};
