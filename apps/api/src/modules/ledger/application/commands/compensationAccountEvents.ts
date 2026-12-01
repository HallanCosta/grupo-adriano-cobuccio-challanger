import type { Account } from '@/modules/ledger/domain/account.js';
import { AccountType } from '@/modules/ledger/domain/accountType.js';
import {
  ACCOUNT_UPDATED_EVENT,
  amountToCentsNumber,
  type AccountUpdatedEvent,
} from '@/modules/ledger/domain/accountUpdatedEvent.js';
import type { Transaction } from '@/modules/ledger/domain/transaction.js';
import {
  isCompensationType,
  TransactionType,
  type CompensableTransactionType,
} from '@/modules/ledger/domain/transactionType.js';

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const compensationCounterpartyName = (
  originalType: CompensableTransactionType,
  amount: bigint,
  metadata: Record<string, unknown> | null,
): string | undefined => {
  if (originalType !== TransactionType.TRANSFER) {
    return undefined;
  }
  // Credit on the original sender: name the recipient who returned the funds.
  return metadataString(
    metadata,
    amount > 0n ? 'destinationDisplayName' : 'sourceDisplayName',
  );
};

/** Builds `account.updated` events for the USER accounts in a committed refund or reversal. */
export const compensationAccountEvents = (
  transaction: Transaction,
  accounts: Account[],
  originalType: CompensableTransactionType,
): AccountUpdatedEvent[] => {
  if (!isCompensationType(transaction.type)) {
    throw new Error('Expected a REFUND or REVERSAL transaction');
  }
  const events: AccountUpdatedEvent[] = [];
  const method = metadataString(transaction.metadata, 'method');
  for (const account of accounts) {
    if (account.type !== AccountType.USER) {
      continue;
    }
    const entry = transaction.entries.find(
      (item) => item.accountPublicId === account.publicId,
    );
    if (!entry) {
      continue;
    }
    const counterpartyName = compensationCounterpartyName(
      originalType,
      entry.amount,
      transaction.metadata,
    );
    events.push({
      type: ACCOUNT_UPDATED_EVENT,
      accountPublicId: account.publicId,
      transactionPublicId: transaction.publicId,
      transactionType: transaction.type,
      originalType,
      amount: amountToCentsNumber(entry.amount),
      ...(counterpartyName ? { counterpartyName } : {}),
      ...(method ? { method } : {}),
    });
  }
  return events;
};
