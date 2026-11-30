import "server-only";
import { apiUrl } from "@/lib/api";
import type { AccountOverview } from "@/lib/accountTypes";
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
