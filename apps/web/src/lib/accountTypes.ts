export const DEPOSIT_METHODS = ["Pix", "Boleto"] as const;

export type DepositMethod = (typeof DEPOSIT_METHODS)[number];

export const isDepositMethod = (value: string): value is DepositMethod =>
  DEPOSIT_METHODS.some((method) => method === value);

export type AccountTransaction = {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  method: string | null;
  counterpartyName?: string;
  counterpartyAccountNumber?: string;
  originalType?: string;
  reversalOf?: string;
  /** The user refunded this movement (Devolução). */
  refunded: boolean;
  /** The system reversed this movement after an inconsistency (Reversal). */
  reversed: boolean;
  /** The recipient can still refund this movement (Devolver). */
  refundable: boolean;
  /** True while a transfer to 99999999-9 is waiting for settlement. */
  pendingSettlement?: boolean;
  createdAt: string;
};

export type AccountOverview = {
  accountId: string;
  accountNumber: string;
  balance: number;
  transactions: AccountTransaction[];
};

export type AccountTransactionsPage = {
  transactions: AccountTransaction[];
  nextCursor: string | null;
};

export const movementTitle = (transaction: AccountTransaction): string => {
  if (transaction.type === "DEPOSIT") {
    return transaction.method
      ? `Depósito via ${transaction.method}`
      : "Depósito";
  }
  if (transaction.type === "TRANSFER") {
    const name = transaction.counterpartyName;
    if (transaction.amount < 0) {
      return name ? `Transferência para ${name}` : "Transferência enviada";
    }
    return name ? `Transferência de ${name}` : "Transferência recebida";
  }
  if (isReversal(transaction)) {
    const name = transaction.counterpartyName;
    return name
      ? `Reversal da transferência para ${name}`
      : "Reversal de transferência";
  }
  if (transaction.type === "REFUND") {
    if (transaction.originalType === "DEPOSIT" || transaction.method) {
      return transaction.method
        ? `Devolução de depósito via ${transaction.method}`
        : "Devolução de depósito";
    }
    const name = transaction.counterpartyName;
    // Recipient returning funds (amount < 0): Devolução para {sender}.
    // Sender receiving them back (amount > 0): Devolução de {recipient}.
    if (transaction.amount < 0) {
      return name ? `Devolução para ${name}` : "Devolução enviada";
    }
    return name ? `Devolução de ${name}` : "Devolução recebida";
  }
  return transaction.type;
};

/** REVERSAL: the system undid a transfer after an inconsistency (not a Devolução). */
export const isReversal = (transaction: AccountTransaction): boolean =>
  transaction.type === "REVERSAL";

export const movementKindLabel = (transaction: AccountTransaction): string => {
  if (isReversal(transaction)) return "Reversal";
  if (transaction.type === "DEPOSIT") return "Depósito";
  if (transaction.type === "TRANSFER") return "Transferência";
  if (transaction.type === "REFUND") return "Devolução";
  return transaction.type;
};
