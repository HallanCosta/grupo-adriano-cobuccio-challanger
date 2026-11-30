"use client";

import { DEPOSIT_METHODS, type DepositMethod } from "@/lib/accountTypes";

type DepositMethodChipsProps = {
  value: DepositMethod;
  onChange: (method: DepositMethod) => void;
};

export const DepositMethodChips = ({
  value,
  onChange,
}: DepositMethodChipsProps) => {
  const handleSelect = (method: DepositMethod) => () => onChange(method);

  return (
    <fieldset className="space-y-1.5">
      <legend className="text-xs text-navy-muted">Forma de depósito</legend>
      <div role="radiogroup" aria-label="Forma de depósito" className="flex flex-wrap gap-2">
        {DEPOSIT_METHODS.map((method) => {
          const selected = method === value;
          return (
            <button
              key={method}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={handleSelect(method)}
              className={[
                "h-10 cursor-pointer rounded-full border px-3 text-sm font-medium transition-colors",
                selected
                  ? "border-gold bg-gold/15 text-gold"
                  : "border-navy-card-border bg-transparent text-navy-muted hover:border-gold/50 hover:text-white",
              ].join(" ")}
            >
              {method}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
};
