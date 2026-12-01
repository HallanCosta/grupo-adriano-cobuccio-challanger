import type { LedgerPosting } from './posting.js';
import type { Transaction } from './transaction.js';
import { type CompensationType, TransactionType } from './transactionType.js';

/**
 * A REFUND and a REVERSAL are both compensations: they undo an original
 * transaction with opposite entries and are linked to it through
 * `transactions.reversal_of` (the "original transaction" link, unique, so an
 * original is compensated at most once). They differ only in who starts them
 * and why, which is recorded in the type and in the metadata.
 */
export const CompensationReason = {
  /** The recipient asked to return the funds. */
  USER_REQUEST: 'user_request',
  /** The system undid the transaction after a processing failure. */
  INCONSISTENCY: 'inconsistency',
} as const;

export type CompensationReason =
  (typeof CompensationReason)[keyof typeof CompensationReason];

export const CompensationInitiator = {
  USER: 'user',
  SYSTEM: 'system',
} as const;

export type CompensationInitiator =
  (typeof CompensationInitiator)[keyof typeof CompensationInitiator];

/** Opposite postings of every entry of the original (shared by refund and reversal). */
export const buildCompensatingPostings = (
  original: Transaction,
): LedgerPosting[] =>
  original.entries.map((entry) => ({
    accountPublicId: entry.accountPublicId,
    amount: -entry.amount,
  }));

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

/**
 * Metadata of a REFUND or REVERSAL: why and by whom it was made, plus the
 * original method and counterparties so the extrato can label it without a join.
 */
export const compensationMetadata = (
  original: Transaction,
  reason: CompensationReason,
  initiatedBy: CompensationInitiator,
): Record<string, unknown> => {
  const metadata: Record<string, unknown> = {
    originalType: original.type,
    originalTransactionPublicId: original.publicId,
    reason,
    initiatedBy,
  };
  const method = metadataString(original.metadata, 'method');
  if (method) {
    metadata.method = method;
  }
  for (const key of [
    'sourceAccountNumber',
    'destinationAccountNumber',
    'sourceDisplayName',
    'destinationDisplayName',
  ]) {
    const value = metadataString(original.metadata, key);
    if (value) {
      metadata[key] = value;
    }
  }
  return metadata;
};

/** Everything `LedgerRepository.post` needs to compensate `original`. */
export const buildCompensation = (
  original: Transaction,
  type: CompensationType,
): {
  type: CompensationType;
  reversalOf: string;
  metadata: Record<string, unknown>;
  postings: LedgerPosting[];
} => ({
  type,
  reversalOf: original.publicId,
  metadata:
    type === TransactionType.REFUND
      ? compensationMetadata(
          original,
          CompensationReason.USER_REQUEST,
          CompensationInitiator.USER,
        )
      : compensationMetadata(
          original,
          CompensationReason.INCONSISTENCY,
          CompensationInitiator.SYSTEM,
        ),
  postings: buildCompensatingPostings(original),
});
