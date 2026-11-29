import { DomainError } from '@/shared/domain/domainError.js';

export class AccountNotFoundError extends DomainError {
  readonly code = 'ACCOUNT_NOT_FOUND';
  readonly kind = 'notFound';

  constructor() {
    super('Conta não encontrada');
  }
}
