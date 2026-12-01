import { DomainError } from '@/shared/domain/domainError.js';

/** Only a TRANSFER can be reversed by the system. */
export class ReversalNotSupportedError extends DomainError {
  readonly code = 'REVERSAL_NOT_SUPPORTED';
  readonly kind = 'businessRule';

  constructor() {
    super('Não é possível reverter esta movimentação.');
  }
}
