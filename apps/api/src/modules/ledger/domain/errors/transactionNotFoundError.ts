import { DomainError } from '@/shared/domain/domainError.js';

export class TransactionNotFoundError extends DomainError {
  readonly code = 'TRANSACTION_NOT_FOUND';
  readonly kind = 'notFound';

  constructor() {
    super('Movimentação não encontrada.');
  }
}
