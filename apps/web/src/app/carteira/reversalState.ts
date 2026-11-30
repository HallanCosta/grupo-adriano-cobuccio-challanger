export type ReversalReceipt = {
  id: string;
  amount: number;
  originalId: string;
  originalType: string;
  method?: string;
  counterpartyName?: string;
  counterpartyAccountNumber?: string;
  balanceAfter: number;
  createdAt: string;
};

export type ReversalState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "success"; reversal: ReversalReceipt };

export const initialReversalState: ReversalState = { status: "idle" };
