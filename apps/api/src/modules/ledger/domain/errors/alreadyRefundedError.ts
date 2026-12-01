import { DomainError } from '@/shared/domain/domainError.js';

export class AlreadyRefundedError extends DomainError {
  readonly code = 'ALREADY_REFUNDED';
  readonly kind = 'conflict';

  constructor() {
    super('Esta movimentação já foi devolvida.');
  }
}
