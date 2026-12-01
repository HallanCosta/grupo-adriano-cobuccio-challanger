import { DomainError } from '@/shared/domain/domainError.js';

/**
 * A committed transfer could not be settled downstream. It never reaches the
 * HTTP layer: `TransferFunds` answers it with an automatic reversal.
 */
export class SettlementFailedError extends DomainError {
  readonly code = 'SETTLEMENT_FAILED';
  readonly kind = 'businessRule';

  constructor(message = 'Falha simulada ao liquidar a transferência.') {
    super(message);
  }
}
