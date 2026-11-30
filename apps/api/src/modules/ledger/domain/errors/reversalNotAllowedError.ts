import { DomainError } from '@/shared/domain/domainError.js';

export class ReversalNotAllowedError extends DomainError {
  readonly code = 'REVERSAL_NOT_ALLOWED';
  readonly kind = 'businessRule';

  constructor() {
    super('Você não pode devolver esta movimentação.');
  }
}
