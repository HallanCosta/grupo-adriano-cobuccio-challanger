export type RefundReceipt = {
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

export type RefundState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "success"; refund: RefundReceipt };

export const initialRefundState: RefundState = { status: "idle" };
