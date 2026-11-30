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
  createdAt: string;
};

export type AccountOverview = {
  accountId: string;
  accountNumber: string;
  balance: number;
  transactions: AccountTransaction[];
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
  return transaction.type;
};

export const movementKindLabel = (type: string): string => {
  if (type === "DEPOSIT") return "Depósito";
  if (type === "TRANSFER") return "Transferência";
  return type;
};
