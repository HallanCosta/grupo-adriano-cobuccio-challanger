import { createHash } from 'node:crypto';
import type { DepositMethod } from './depositMethod.js';

/** Stable fingerprint of a deposit request, used to detect key reuse with a different payload. */
export const hashDepositRequest = (
  amount: bigint,
  method: DepositMethod,
): string =>
  createHash('sha256')
    .update(JSON.stringify({ amount: amount.toString(), method }))
    .digest('hex');

/** Stable fingerprint of a transfer request, used to detect key reuse with a different payload. */
export const hashTransferRequest = (
  destinationAccountNumber: string,
  amount: bigint,
): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        destinationAccountNumber,
        amount: amount.toString(),
      }),
    )
    .digest('hex');

/** Stable fingerprint of a reversal request, used to detect key reuse with a different payload. */
export const hashReversalRequest = (transactionPublicId: string): string =>
  createHash('sha256')
    .update(JSON.stringify({ transactionPublicId }))
    .digest('hex');

