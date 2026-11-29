import { DomainError } from '@/shared/domain/domainError.js';

export class IdempotencyKeyConflictError extends DomainError {
  readonly code = 'IDEMPOTENCY_KEY_CONFLICT';
  readonly kind = 'conflict';

  constructor() {
    super('Esta chave de idempotência já foi usada com outro payload');
  }
}
