import type { ReactNode } from "react";

type TopbarFrameProps = {
  children: ReactNode;
};

/** Shared chrome for the compact site header (signed-in and signed-out). */
export const TopbarFrame = ({ children }: TopbarFrameProps) => (
  <header className="relative z-10 border-b border-navy-card-border bg-[rgba(2,16,36,0.72)] backdrop-blur-md">
    <div className="mx-auto flex h-16 max-w-[960px] items-center justify-between gap-4 px-4">
      {children}
    </div>
  </header>
);
