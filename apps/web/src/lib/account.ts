import "server-only";
import { apiUrl } from "@/lib/api";
import type {
  AccountOverview,
  AccountTransactionsPage,
} from "@/lib/accountTypes";
import { readSessionToken } from "@/lib/session";

/**
 * Loads the signed-in user's account from the API. The session token is read
 * from the httpOnly `gac_session` cookie, the same way `getCurrentUser` does.
 * Returns `null` when there is no session or the API rejects the token.
 */
export const getAccount = async (): Promise<AccountOverview | null> => {
  const token = await readSessionToken();
  if (!token) return null;

  const response = await fetch(apiUrl("/accounts/me"), {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error(`Falha ao consultar a conta (HTTP ${response.status})`);
  }

  return (await response.json()) as AccountOverview;
};

/** Loads one page of the signed-in user's movements, newest first. */
export const getAccountTransactions = async (options?: {
  cursor?: string;
  limit?: number;
}): Promise<AccountTransactionsPage | null> => {
  const token = await readSessionToken();
  if (!token) return null;

  const url = new URL(apiUrl("/accounts/me/transactions"));
  if (options?.cursor) {
    url.searchParams.set("cursor", options.cursor);
  }
  if (options?.limit !== undefined) {
    url.searchParams.set("limit", String(options.limit));
  }

  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error(
      `Falha ao consultar o extrato (HTTP ${response.status})`,
    );
  }

  return (await response.json()) as AccountTransactionsPage;
};

