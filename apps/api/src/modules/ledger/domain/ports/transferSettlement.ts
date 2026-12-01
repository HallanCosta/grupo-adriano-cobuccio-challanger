export type SettleTransferInput = {
  transactionPublicId: string;
  destinationAccountNumber: string;
};

/**
 * Step that runs after a transfer commits, standing in for a downstream
 * system (clearing house, external network). Throws `SettlementFailedError`
 * when the transfer cannot be settled, which triggers a system reversal.
 */
export abstract class TransferSettlement {
  abstract settle(input: SettleTransferInput): Promise<void>;

  /**
   * When true, settlement runs after the HTTP response, so the debit
   * appears in the extrato before a possible reversal.
   */
  abstract requiresDeferredSettlement(destinationAccountNumber: string): boolean;
}
