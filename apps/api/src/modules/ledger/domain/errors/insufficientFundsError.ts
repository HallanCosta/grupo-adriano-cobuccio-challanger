import { DomainError } from '@/shared/domain/domainError.js';

export class InsufficientFundsError extends DomainError {
  readonly code = 'INSUFFICIENT_FUNDS';
  readonly kind = 'businessRule';

  constructor() {
    super('Saldo insuficiente');
  }
}
