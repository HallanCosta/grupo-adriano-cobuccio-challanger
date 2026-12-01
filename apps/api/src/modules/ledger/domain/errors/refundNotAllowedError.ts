import { DomainError } from '@/shared/domain/domainError.js';

export class RefundNotAllowedError extends DomainError {
  readonly code = 'REFUND_NOT_ALLOWED';
  readonly kind = 'businessRule';

  constructor() {
    super('Você não pode devolver esta movimentação.');
  }
}
