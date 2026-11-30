import { DomainError } from '@/shared/domain/domainError.js';

export class SelfTransferError extends DomainError {
  readonly code = 'SELF_TRANSFER';
  readonly kind = 'businessRule';

  constructor() {
    super('Não é possível transferir para a própria conta');
  }
}
