"use client";

import type { ChangeEvent } from "react";

type TransferAccountFieldProps = {
  value: string;
  error?: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
};

export const TransferAccountField = ({
  value,
  error,
  onChange,
}: TransferAccountFieldProps) => (
  <div className="space-y-1.5">
    <label
      htmlFor="transfer-account-number"
      className="block text-xs text-navy-muted"
    >
      Número da conta
    </label>
    <input
      id="transfer-account-number"
      inputMode="numeric"
      autoComplete="off"
      placeholder="00000000-0"
      value={value}
      onChange={onChange}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? "transfer-account-number-error" : undefined}
      className={[
        "h-10 w-full rounded-lg border bg-navy-input px-3 font-mono text-sm text-navy-input-text outline-none placeholder:text-navy-placeholder",
        error ? "border-danger" : "border-navy-input-border",
      ].join(" ")}
    />
    {error ? (
      <p
        id="transfer-account-number-error"
        role="alert"
        className="text-xs text-danger"
      >
        {error}
      </p>
    ) : null}
  </div>
);
