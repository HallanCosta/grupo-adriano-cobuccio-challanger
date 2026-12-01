import { DomainError } from '@/shared/domain/domainError.js';

/**
 * Raised by the ledger when the unique link to the original transaction is
 * hit (a concurrent refund or reversal won). Commands re-read the winner and
 * answer with `AlreadyRefundedError` or `AlreadyReversedError`.
 */
export class AlreadyCompensatedError extends DomainError {
  readonly code = 'ALREADY_COMPENSATED';
  readonly kind = 'conflict';

  constructor() {
    super('Esta movimentação já foi devolvida ou revertida.');
  }
}
