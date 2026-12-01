import { formatBrlFromCents } from "@/lib/money";

export type AccountUpdatedPayload = {
  type: "account.updated";
  accountPublicId: string;
  transactionPublicId: string;
  transactionType: "DEPOSIT" | "TRANSFER" | "REFUND" | "REVERSAL";
  originalType?: "DEPOSIT" | "TRANSFER";
  amount: number;
  counterpartyName?: string;
  method?: string;
};

export type AccountEventToastContent = {
  message: string;
  tone?: "default" | "warning";
};

/**
 * Portuguese toast for an incoming account update. Returns null when the
 * movement is one the signed-in user just confirmed in a dialog (outgoing
 * transfer or a refund they initiated), so we only refresh the page.
 */
export const accountEventToastMessage = (
  event: AccountUpdatedPayload,
): AccountEventToastContent | null => {
  const money = formatBrlFromCents(Math.abs(event.amount));

  if (event.transactionType === "REVERSAL" && event.amount > 0) {
    return {
      message:
        "Transferência revertida por inconsistência (falha simulada). O valor voltou para sua conta.",
      tone: "warning",
    };
  }

  if (event.transactionType === "TRANSFER" && event.amount > 0) {
    const name = event.counterpartyName ?? "alguém";
    return { message: `Você recebeu ${money} de ${name}` };
  }

  if (
    event.transactionType === "REFUND" &&
    event.originalType === "TRANSFER" &&
    event.amount > 0
  ) {
    const name = event.counterpartyName ?? "Alguém";
    return { message: `${name} devolveu ${money}` };
  }

  if (event.transactionType === "DEPOSIT" && event.amount > 0) {
    return { message: `Depósito de ${money} concluído` };
  }

  if (
    event.transactionType === "REFUND" &&
    event.originalType === "DEPOSIT" &&
    event.amount < 0
  ) {
    return { message: `Depósito de ${money} foi devolvido` };
  }

  return null;
};
