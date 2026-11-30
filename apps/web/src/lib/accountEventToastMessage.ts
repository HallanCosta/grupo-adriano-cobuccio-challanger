import { formatBrlFromCents } from "@/lib/money";

export type AccountUpdatedPayload = {
  type: "account.updated";
  accountPublicId: string;
  transactionPublicId: string;
  transactionType: "DEPOSIT" | "TRANSFER" | "REVERSAL";
  originalType?: "DEPOSIT" | "TRANSFER";
  amount: number;
  counterpartyName?: string;
  method?: string;
};

/**
 * Portuguese toast for an incoming account update. Returns null when the
 * movement is one the signed-in user just confirmed in a dialog (outgoing
 * transfer or a reversal they initiated), so we only refresh the page.
 */
export const accountEventToastMessage = (
  event: AccountUpdatedPayload,
): string | null => {
  const money = formatBrlFromCents(Math.abs(event.amount));

  if (event.transactionType === "TRANSFER" && event.amount > 0) {
    const name = event.counterpartyName ?? "alguém";
    return `Você recebeu ${money} de ${name}`;
  }

  if (
    event.transactionType === "REVERSAL" &&
    event.originalType === "TRANSFER" &&
    event.amount > 0
  ) {
    const name = event.counterpartyName ?? "Alguém";
    return `${name} devolveu ${money}`;
  }

  if (event.transactionType === "DEPOSIT" && event.amount > 0) {
    return `Depósito de ${money} concluído`;
  }

  if (
    event.transactionType === "REVERSAL" &&
    event.originalType === "DEPOSIT" &&
    event.amount < 0
  ) {
    return `Depósito de ${money} foi devolvido`;
  }

  return null;
};
