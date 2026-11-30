import { redirect } from "next/navigation";
import { AccountShell } from "@/components/templates/accountShell";
import { AccountTopbar } from "@/components/organisms/accountTopbar";
import { getAccount } from "@/lib/account";
import { getCurrentUser } from "@/lib/currentUser";
import { firstNameOf } from "@/lib/firstName";
import { AccountHome } from "./accountHome";
import { logout } from "./actions";

/** Reads the session per request, so it must render behind a Suspense boundary. */
export const CarteiraContent = async () => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const account = await getAccount();
  if (!account) redirect("/login");

  const firstName = firstNameOf(user.name);

  return (
    <AccountShell>
      <AccountTopbar firstName={firstName} logoutAction={logout} />
      <AccountHome firstName={firstName} account={account} />
    </AccountShell>
  );
};
