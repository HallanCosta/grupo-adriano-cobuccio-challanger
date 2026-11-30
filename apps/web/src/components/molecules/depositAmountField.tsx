"use client";

import type { ChangeEvent } from "react";
import { formatCentsInput, parseDigitsToCents } from "@/lib/money";

type DepositAmountFieldProps = {
  id?: string;
  label?: string;
  cents: number;
  error?: string;
  onCentsChange: (cents: number) => void;
};

export const DepositAmountField = ({
  id = "deposit-amount",
  label = "Valor do depósito",
  cents,
  error,
  onCentsChange,
}: DepositAmountFieldProps) => {
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onCentsChange(parseDigitsToCents(event.target.value));
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs text-navy-muted">
        {label}
      </label>
      <div
        className={[
          "flex h-10 items-center gap-2 rounded-lg border bg-navy-input px-3",
          error ? "border-danger" : "border-navy-input-border",
        ].join(" ")}
      >
        <span className="text-sm font-medium text-navy-muted">R$</span>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          placeholder="0,00"
          value={formatCentsInput(cents)}
          onChange={handleChange}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-full w-full bg-transparent text-sm text-navy-input-text outline-none placeholder:text-navy-placeholder"
        />
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
};
