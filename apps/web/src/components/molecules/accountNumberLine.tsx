"use client";

import { useEffect, useRef, useState } from "react";
import { Copy } from "lucide-react";

type AccountNumberLineProps = {
  accountNumber: string;
};

export const AccountNumberLine = ({
  accountNumber,
}: AccountNumberLineProps) => {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(resetTimer.current);
  }, []);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(accountNumber);
    window.clearTimeout(resetTimer.current);
    setCopied(true);
    resetTimer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-2 flex items-center gap-2 text-sm text-navy-muted">
      <p>
        Conta{" "}
        <span
          data-testid="account-number"
          className="font-mono tabular-nums text-white/90"
        >
          {accountNumber}
        </span>
      </p>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copiar número da conta"
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-navy-muted hover:bg-white/5 hover:text-gold focus-visible:outline-none"
      >
        <Copy
          aria-hidden="true"
          strokeWidth={1.7}
          className="size-3.5 stroke-current"
        />
      </button>
      {copied ? (
        <span role="status" className="text-xs text-ok">
          Copiado
        </span>
      ) : null}
    </div>
  );
};
