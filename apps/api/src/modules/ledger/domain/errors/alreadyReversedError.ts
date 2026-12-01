import { DomainError } from '@/shared/domain/domainError.js';

export class AlreadyReversedError extends DomainError {
  readonly code = 'ALREADY_REVERSED';
  readonly kind = 'conflict';

  constructor() {
    super('Esta transferência já foi revertida pelo sistema.');
  }
}
