import { DomainError } from '@/shared/domain/domainError.js';

/**
 * An outbox row has an unknown type or a malformed payload. Retrying cannot
 * fix it, so the worker marks it DEAD right away. Never reaches HTTP.
 */
export class InvalidOutboxEventError extends DomainError {
  readonly code = 'INVALID_OUTBOX_EVENT';
  readonly kind = 'businessRule';

  constructor(message = 'Evento do outbox inválido.') {
    super(message);
  }
}
