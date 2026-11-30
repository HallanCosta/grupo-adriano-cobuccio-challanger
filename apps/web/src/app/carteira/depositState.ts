import type { DepositMethod } from "@/lib/accountTypes";

export type DepositField = "amount" | "method";

export type DepositSuccess = {
  id: string;
  amount: number;
  method: DepositMethod;
  balanceAfter: number;
  createdAt: string;
};

export type DepositState =
  | { status: "idle" }
  | { status: "success"; deposit: DepositSuccess }
  | {
      status: "error";
      message: string;
      fieldErrors: Partial<Record<DepositField, string>>;
    };

export const initialDepositState: DepositState = { status: "idle" };
