"use server";

import { getAccountTransactions } from "@/lib/account";
import type { AccountTransactionsPage } from "@/lib/accountTypes";

export type LoadExtratoPageResult =
  | ({ ok: true } & AccountTransactionsPage)
  | { ok: false; message: string };

export const loadExtratoPage = async (
  cursor: string,
): Promise<LoadExtratoPageResult> => {
  const page = await getAccountTransactions({ cursor });
  if (!page) {
    return { ok: false, message: "Sessão expirada. Entre novamente." };
  }
  return { ok: true, ...page };
};
