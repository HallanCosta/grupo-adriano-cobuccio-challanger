import { DomainError } from '@/shared/domain/domainError.js';

export class ReversalNotSupportedError extends DomainError {
  readonly code = 'REVERSAL_NOT_SUPPORTED';
  readonly kind = 'businessRule';

  constructor() {
    super('Não é possível devolver esta movimentação.');
  }
}
