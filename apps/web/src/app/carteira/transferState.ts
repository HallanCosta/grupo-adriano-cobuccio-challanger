export type TransferField = "destinationAccountNumber" | "amount";

export type TransferRecipient = {
  accountNumber: string;
  displayName: string;
};

export type TransferReversal = {
  id: string;
  reason: "inconsistency";
  /** Balance after the amount came back. */
  balanceAfter: number;
  createdAt: string;
};

export type TransferSuccess = {
  id: string;
  status: "COMPLETED" | "PENDING_SETTLEMENT" | "REVERSED";
  /** Present when the system reversed the transfer after a failure. */
  reversal?: TransferReversal;
  amount: number;
  destinationAccountNumber: string;
  destinationDisplayName: string;
  balanceAfter: number;
  createdAt: string;
};

export type TransferState =
  | { status: "idle" }
  | { status: "success"; transfer: TransferSuccess }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<TransferField, string>>;
    };

export const initialTransferState: TransferState = { status: "idle" };

export type LookupState =
  | { status: "idle" }
  | { status: "success"; recipient: TransferRecipient }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<TransferField, string>>;
    };
