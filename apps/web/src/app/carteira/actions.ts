"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiUrl } from "@/lib/api";
import { isDepositMethod } from "@/lib/accountTypes";
import { endSession, readSessionToken } from "@/lib/session";
import type { DepositField, DepositState } from "./depositState";

type ApiError = {
  message?: string | string[];
  errors?: { field: string; message: string }[];
};

type ApiDeposit = {
  id: string;
  amount: number;
  method: string;
  balanceAfter: number;
  createdAt: string;
};

const FIELDS: readonly DepositField[] = ["amount", "method"];

/**
 * Posts a deposit to the API using the session cookie as a Bearer token.
 * The Idempotency-Key must come from the form (generated once per submit
 * attempt on the client) so a retry or double-click reuses the same key.
 */
export const depositFunds = async (
  _previous: DepositState,
  formData: FormData,
): Promise<DepositState> => {
  const amount = Number.parseInt(String(formData.get("amount") ?? ""), 10);
  const method = String(formData.get("method") ?? "");
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();

  if (!Number.isInteger(amount) || amount <= 0) {
    return {
      status: "error",
      message: "Informe um valor maior que zero.",
      fieldErrors: { amount: "Informe um valor maior que zero." },
    };
  }

  if (!isDepositMethod(method)) {
    return {
      status: "error",
      message: "Escolha uma forma de depósito.",
      fieldErrors: { method: "Escolha uma forma de depósito." },
    };
  }

  if (!idempotencyKey) {
    return {
      status: "error",
      message: "Não foi possível confirmar o depósito. Tente novamente.",
      fieldErrors: {},
    };
  }

  const token = await readSessionToken();
  if (!token) redirect("/login");

  let response: Response;
  try {
    response = await fetch(apiUrl("/accounts/me/deposits"), {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "Idempotency-Key": idempotencyKey,
        "x-correlation-id": randomUUID(),
      },
      body: JSON.stringify({ amount, method }),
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
    const body = (await response.json()) as ApiDeposit;
    revalidatePath("/carteira");
    return {
      status: "success",
      deposit: {
        id: body.id,
        amount: body.amount,
        method: isDepositMethod(body.method) ? body.method : method,
        balanceAfter: body.balanceAfter,
        createdAt: body.createdAt,
      },
    };
  }

  const body = (await response.json().catch(() => ({}))) as ApiError;
  const fieldErrors: Partial<Record<DepositField, string>> = {};

  for (const error of body.errors ?? []) {
    const field = FIELDS.find((candidate) => candidate === error.field);
    if (field && !fieldErrors[field]) fieldErrors[field] = error.message;
  }

  return {
    status: "error",
    message: messageFor(response.status, body),
    fieldErrors,
  };
};

export const logout = async (): Promise<void> => {
  await endSession();
  redirect("/login");
};

const messageFor = (status: number, body: ApiError): string => {
  if (status === 422) {
    return typeof body.message === "string"
      ? body.message
      : "No momento o sistema não consegue cobrir este depósito. Tente um valor menor ou volte mais tarde.";
  }
  if (status === 409) {
    return "Este depósito já foi iniciado com outros dados. Feche e comece um novo depósito.";
  }
  if (status === 400) {
    return typeof body.message === "string"
      ? body.message
      : "Revise os campos destacados.";
  }
  return "Algo deu errado ao depositar. Tente novamente.";
};
