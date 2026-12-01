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

export const movementKindLabel = (type: string): string => {
  if (type === "DEPOSIT") return "Depósito";
  if (type === "TRANSFER") return "Transferência";
  if (type === "REFUND") return "Devolução";
  return type;
};
