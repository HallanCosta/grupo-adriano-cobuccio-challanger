import { DomainError } from '@/shared/domain/domainError.js';

export class InsufficientSystemFundsError extends DomainError {
  readonly code = 'INSUFFICIENT_SYSTEM_FUNDS';
  readonly kind = 'businessRule';

  constructor() {
    super('Não há fundos suficientes para este depósito');
  }
}
