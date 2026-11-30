"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiUrl } from "@/lib/api";
import { endSession, readSessionToken } from "@/lib/session";
import type { ReversalState } from "./reversalState";

type ApiError = {
  code?: string;
  message?: string | string[];
};

type ApiReversal = {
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

const authorized = async (): Promise<string> => {
  const token = await readSessionToken();
  if (!token) redirect("/login");
  return token;
};

export const reverseTransaction = async (
  _previous: ReversalState,
  formData: FormData,
): Promise<ReversalState> => {
  const transactionId = String(formData.get("transactionId") ?? "").trim();
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();

  if (!transactionId || !idempotencyKey) {
    return {
      status: "error",
      message: "Não foi possível confirmar a devolução. Tente novamente.",
    };
  }

  const token = await authorized();

  let response: Response;
  try {
    response = await fetch(
      apiUrl(`/accounts/me/transactions/${transactionId}/reversal`),
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "Idempotency-Key": idempotencyKey,
          "x-correlation-id": randomUUID(),
        },
        cache: "no-store",
      },
    );
  } catch {
    return {
      status: "error",
      message: "Não foi possível falar com a API. Tente novamente.",
    };
  }

  if (response.status === 401) {
    await endSession();
    redirect("/login");
  }

  if (response.status === 201) {
    const body = (await response.json()) as ApiReversal;
    revalidatePath("/carteira");
    return {
      status: "success",
      reversal: {
        id: body.id,
        amount: body.amount,
        originalId: body.originalId,
        originalType: body.originalType,
        method: body.method,
        counterpartyName: body.counterpartyName,
        counterpartyAccountNumber: body.counterpartyAccountNumber,
        balanceAfter: body.balanceAfter,
        createdAt: body.createdAt,
      },
    };
  }

  const body = (await response.json().catch(() => ({}))) as ApiError;
  return {
    status: "error",
    message: reversalMessageFor(response.status, body),
  };
};

const reversalMessageFor = (status: number, body: ApiError): string => {
  if (typeof body.message === "string" && body.message.length > 0) {
    return body.message;
  }
  if (status === 409) {
    return "Esta movimentação já foi devolvida.";
  }
  if (status === 404) {
    return "Movimentação não encontrada.";
  }
  if (status === 422) {
    return "Você não pode devolver esta movimentação.";
  }
  if (status === 400) {
    return "Não foi possível confirmar a devolução. Tente novamente.";
  }
  return "Algo deu errado ao devolver. Tente novamente.";
};
