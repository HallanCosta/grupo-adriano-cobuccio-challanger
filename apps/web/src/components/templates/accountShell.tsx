import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { DecorativeBackground } from "@/components/atoms/decorativeBackground";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});

type AccountShellProps = {
  children: ReactNode;
};

/** Signed-in page frame: navy background without the centered auth card. */
export const AccountShell = ({ children }: AccountShellProps) => (
  <div
    className={`${inter.className} relative flex min-h-svh flex-1 flex-col overflow-x-hidden bg-[radial-gradient(ellipse_at_50%_0%,var(--navy-soft)_0%,var(--navy)_55%)] text-white`}
  >
    <DecorativeBackground />
    <div className="relative z-10 flex flex-1 flex-col">{children}</div>
  </div>
);

export const AccountPageFallback = () => (
  <AccountShell>
    <div className="mx-auto w-full max-w-[960px] px-4 py-10">
      <p className="text-sm text-navy-muted">Carregando…</p>
    </div>
  </AccountShell>
);
