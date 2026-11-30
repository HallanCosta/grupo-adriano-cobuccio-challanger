import { redirect } from "next/navigation";
import { AccountShell } from "@/components/templates/accountShell";
import { getAccountTransactions } from "@/lib/account";
import { getCurrentUser } from "@/lib/currentUser";
import { ExtratoList } from "./extratoList";

/** Reads the session per request, so it must render behind a Suspense boundary. */
export const ExtratoContent = async () => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const page = await getAccountTransactions();
  if (!page) redirect("/login");

  return (
    <AccountShell>
      <ExtratoList
        initialTransactions={page.transactions}
        initialNextCursor={page.nextCursor}
      />
    </AccountShell>
  );
};
