import { DomainError } from '@/shared/domain/domainError.js';

export class RefundNotSupportedError extends DomainError {
  readonly code = 'REFUND_NOT_SUPPORTED';
  readonly kind = 'businessRule';

  constructor() {
    super('Não é possível devolver esta movimentação.');
  }
}
