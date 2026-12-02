import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/currentUser";

/** Block prerender: this route only redirects after reading the session cookie. */
export const instant = false;

/** `/` has no landing page: send the visitor to the carteira or to login. */
export default async function Home() {
  const user = await getCurrentUser();
  redirect(user ? "/carteira" : "/login");
}
