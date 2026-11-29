import { DomainError } from '@/shared/domain/domainError.js';

export class UnbalancedTransactionError extends DomainError {
  readonly code = 'UNBALANCED_TRANSACTION';
  readonly kind = 'businessRule';

  constructor() {
    super(
      'A transação deve ter dois lançamentos em contas distintas cujos valores somam zero',
    );
  }
}
