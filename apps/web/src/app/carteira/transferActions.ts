"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiUrl } from "@/lib/api";
import { isTransferDestinationAccountNumber } from "@/lib/accountNumber";
import { endSession, readSessionToken } from "@/lib/session";
import type {
  LookupState,
  TransferField,
  TransferReversal,
  TransferState,
} from "./transferState";

type ApiError = {
  code?: string;
  message?: string | string[];
  errors?: { field: string; message: string }[];
};

type ApiRecipient = {
  accountNumber: string;
  displayName: string;
};

type ApiTransfer = {
  id: string;
  status?: "COMPLETED" | "PENDING_SETTLEMENT" | "REVERSED";
  reversal?: TransferReversal;
  amount: number;
  destinationAccountNumber: string;
  destinationDisplayName: string;
  balanceAfter: number;
  createdAt: string;
};

const FIELDS: readonly TransferField[] = ["destinationAccountNumber", "amount"];

const authorized = async (): Promise<string> => {
  const token = await readSessionToken();
  if (!token) redirect("/login");
  return token;
};

const fieldErrorsFrom = (
  body: ApiError,
): Partial<Record<TransferField, string>> => {
  const fieldErrors: Partial<Record<TransferField, string>> = {};
  for (const error of body.errors ?? []) {
    const field = FIELDS.find((candidate) => candidate === error.field);
    if (field && !fieldErrors[field]) fieldErrors[field] = error.message;
  }
  return fieldErrors;
};

export const lookupRecipient = async (
  accountNumber: string,
): Promise<LookupState> => {
  const trimmed = accountNumber.trim();
  if (!isTransferDestinationAccountNumber(trimmed)) {
    return {
      status: "error",
      message:
        "Informe um número de conta válido (8 dígitos, hífen e dígito verificador).",
      fieldErrors: {
        destinationAccountNumber:
          "Informe um número de conta válido (8 dígitos, hífen e dígito verificador).",
      },
    };
  }

  const token = await authorized();

  let response: Response;
  try {
    const params = new URLSearchParams({ accountNumber: trimmed });
    response = await fetch(apiUrl(`/accounts/lookup?${params}`), {
      headers: {
        authorization: `Bearer ${token}`,
        "x-correlation-id": randomUUID(),
      },
      cache: "no-store",
    });
  } catch {
    return {
      status: "error",
      message: "Não foi possível falar com a API. Tente novamente.",
      fieldErrors: {},
    };
  }

  if (response.status === 401) {
    await endSession();
    redirect("/login");
  }

  if (response.ok) {
    const body = (await response.json()) as ApiRecipient;
    return { status: "success", recipient: body };
  }

  const body = (await response.json().catch(() => ({}))) as ApiError;
  return {
    status: "error",
    message: lookupMessageFor(response.status, body),
    fieldErrors: fieldErrorsFrom(body),
  };
};

export const transferFunds = async (
  _previous: TransferState,
  formData: FormData,
): Promise<TransferState> => {
  const amount = Number.parseInt(String(formData.get("amount") ?? ""), 10);
  const destinationAccountNumber = String(
    formData.get("destinationAccountNumber") ?? "",
  ).trim();
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();

  if (!isTransferDestinationAccountNumber(destinationAccountNumber)) {
    return {
      status: "error",
      message:
        "Informe um número de conta válido (8 dígitos, hífen e dígito verificador).",
      fieldErrors: {
        destinationAccountNumber:
          "Informe um número de conta válido (8 dígitos, hífen e dígito verificador).",
      },
    };
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    return {
      status: "error",
      message: "Informe um valor maior que zero.",
      fieldErrors: { amount: "Informe um valor maior que zero." },
    };
  }

  if (!idempotencyKey) {
    return {
      status: "error",
      message: "Não foi possível confirmar a transferência. Tente novamente.",
      fieldErrors: {},
    };
  }

  const token = await authorized();

  let response: Response;
  try {
    response = await fetch(apiUrl("/accounts/me/transfers"), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "Idempotency-Key": idempotencyKey,
        "x-correlation-id": randomUUID(),
      },
      body: JSON.stringify({ destinationAccountNumber, amount }),
      cache: "no-store",
    });
  } catch {
    return {
      status: "error",
      message: "Não foi possível falar com a API. Tente novamente.",
      fieldErrors: {},
    };
  }

  if (response.status === 401) {
    await endSession();
    redirect("/login");
  }

  if (response.status === 201) {
    const body = (await response.json()) as ApiTransfer;
    revalidatePath("/carteira");
    return {
      status: "success",
      transfer: {
        id: body.id,
        status: body.status ?? "COMPLETED",
        ...(body.reversal ? { reversal: body.reversal } : {}),
        amount: body.amount,
        destinationAccountNumber: body.destinationAccountNumber,
        destinationDisplayName: body.destinationDisplayName,
        balanceAfter: body.balanceAfter,
        createdAt: body.createdAt,
      },
    };
  }

  const body = (await response.json().catch(() => ({}))) as ApiError;
  return {
    status: "error",
    message: transferMessageFor(response.status, body),
    fieldErrors: fieldErrorsFrom(body),
  };
};

const lookupMessageFor = (status: number, body: ApiError): string => {
  if (status === 422) {
    return typeof body.message === "string"
      ? body.message
      : "Não é possível transferir para a própria conta.";
  }
  if (status === 404) {
    return "Conta de destino não encontrada.";
  }
  if (status === 400) {
    return typeof body.message === "string"
      ? body.message
      : "Revise o número da conta.";
  }
  return "Algo deu errado ao consultar a conta. Tente novamente.";
};

const transferMessageFor = (status: number, body: ApiError): string => {
  if (status === 422) {
    return typeof body.message === "string"
      ? body.message
      : "Não foi possível concluir a transferência.";
  }
  if (status === 404) {
    return "Conta de destino não encontrada.";
  }
  if (status === 409) {
    return "Esta transferência já foi iniciada com outros dados. Feche e comece uma nova transferência.";
  }
  if (status === 400) {
    return typeof body.message === "string"
      ? body.message
      : "Revise os campos destacados.";
  }
  return "Algo deu errado ao transferir. Tente novamente.";
};
