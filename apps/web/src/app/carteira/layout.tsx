import type { ReactNode } from "react";
import { AccountRealtimeListener } from "./accountRealtimeListener";

type CarteiraLayoutProps = {
  children: ReactNode;
};

/** Keeps the EventSource mounted across `router.refresh()` of the page. */
export default function CarteiraLayout({ children }: CarteiraLayoutProps) {
  return (
    <>
      <AccountRealtimeListener />
      {children}
    </>
  );
}
