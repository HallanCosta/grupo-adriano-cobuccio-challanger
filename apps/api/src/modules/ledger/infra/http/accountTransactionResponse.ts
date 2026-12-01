import { isDepositMethod } from '@/modules/ledger/domain/depositMethod.js';
import { SIMULATED_FAILURE_ACCOUNT_NUMBER } from '@/modules/ledger/domain/simulatedFailureAccount.js';
import type { AccountMovement } from '@/modules/ledger/domain/ports/ledgerRepository.js';
import { toCentsNumber } from './cents.js';

export type AccountTransactionResponse = {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  method?: string;
  counterpartyName?: string;
  counterpartyAccountNumber?: string;
  originalType?: string;
  reversalOf?: string;
  /** The original was refunded by a user (Devolução). */
  refunded: boolean;
  /** The original was reversed by the system (Reversal, inconsistency). */
  reversed: boolean;
  /** The recipient can still refund this movement (Devolver). */
  refundable: boolean;
  /** True while a deferred settlement (account 99999999-9) has not finished. */
  pendingSettlement?: boolean;
  createdAt: string;
};

export const toAccountTransactionResponse = (
  movement: AccountMovement,
): AccountTransactionResponse => {
  const method = isDepositMethod(movement.metadata?.method)
    ? movement.metadata.method
    : undefined;
  const counterparty = counterpartyFrom(movement);
  const originalType = metadataString(movement.metadata, 'originalType');
  return {
    id: movement.transactionPublicId,
    type: movement.type,
    amount: toCentsNumber(movement.amount),
    balanceAfter: toCentsNumber(movement.balanceAfter),
    ...(method ? { method } : {}),
    ...(counterparty.counterpartyName
      ? { counterpartyName: counterparty.counterpartyName }
      : {}),
    ...(counterparty.counterpartyAccountNumber
      ? {
          counterpartyAccountNumber: counterparty.counterpartyAccountNumber,
        }
      : {}),
    ...(originalType ? { originalType } : {}),
    ...(movement.reversalOf ? { reversalOf: movement.reversalOf } : {}),
    refunded: movement.refunded,
    reversed: movement.reversed,
    refundable: isRefundableMovement(movement),
    ...(isPendingSettlement(movement) ? { pendingSettlement: true } : {}),
    createdAt: movement.createdAt.toISOString(),
  };
};

const metadataString = (
  metadata: Record<string, unknown> | null,
  key: string,
): string | undefined => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const counterpartyFrom = (movement: {
  type: string;
  amount: bigint;
  metadata: Record<string, unknown> | null;
}): { counterpartyName?: string; counterpartyAccountNumber?: string } => {
  if (movement.type === 'TRANSFER') {
    const outgoing = movement.amount < 0n;
    return {
      counterpartyName: metadataString(
        movement.metadata,
        outgoing ? 'destinationDisplayName' : 'sourceDisplayName',
      ),
      counterpartyAccountNumber: metadataString(
        movement.metadata,
        outgoing ? 'destinationAccountNumber' : 'sourceAccountNumber',
      ),
    };
  }
  if (movement.type === 'REFUND' || movement.type === 'REVERSAL') {
    // Opposite of the original transfer signs: money returning to the
    // sender still names the original destination.
    const returningToSender = movement.amount > 0n;
    return {
      counterpartyName: metadataString(
        movement.metadata,
        returningToSender ? 'destinationDisplayName' : 'sourceDisplayName',
      ),
      counterpartyAccountNumber: metadataString(
        movement.metadata,
        returningToSender
          ? 'destinationAccountNumber'
          : 'sourceAccountNumber',
      ),
    };
  }
  return {};
};

const isRefundableMovement = (movement: {
  type: string;
  amount: bigint;
  refunded: boolean;
  reversed: boolean;
}): boolean => {
  if (movement.refunded || movement.reversed) {
    return false;
  }
  if (movement.type === 'DEPOSIT') {
    return movement.amount > 0n;
  }
  if (movement.type === 'TRANSFER') {
    return movement.amount > 0n;
  }
  return false;
};

const isPendingSettlement = (movement: {
  type: string;
  refunded: boolean;
  reversed: boolean;
  metadata: Record<string, unknown> | null;
}): boolean =>
  movement.type === 'TRANSFER' &&
  !movement.refunded &&
  !movement.reversed &&
  metadataString(movement.metadata, 'destinationAccountNumber') ===
    SIMULATED_FAILURE_ACCOUNT_NUMBER;
