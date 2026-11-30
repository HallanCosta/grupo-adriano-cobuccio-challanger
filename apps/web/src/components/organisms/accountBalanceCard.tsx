"use client";

import { ArrowDownToLine, ArrowLeftRight, Eye, EyeOff, ReceiptText } from "lucide-react";
import { AlertBanner } from "@/components/molecules/alertBanner";
import { QuickActionButton } from "@/components/molecules/quickActionButton";
import { formatBrlFromCents } from "@/lib/money";

type AccountBalanceCardProps = {
  balance: number;
  hidden: boolean;
  onToggleHidden: () => void;
  onDeposit: () => void;
  onTransfer: () => void;
};

export const AccountBalanceCard = ({
  balance,
  hidden,
  onToggleHidden,
  onDeposit,
  onTransfer,
}: AccountBalanceCardProps) => {
  const isNegative = balance < 0;
  const formatted = formatBrlFromCents(balance);

  return (
    <section
      aria-labelledby="saldo-heading"
      className="rounded-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.25)] backdrop-blur-[8px] sm:p-6"
    >
      <h2 id="saldo-heading" className="text-sm font-medium text-navy-muted">
        Saldo disponível
      </h2>

      <div className="mt-2 flex items-center gap-2">
        <p
          data-testid="account-balance"
          className={[
            "text-4xl font-semibold tracking-tight tabular-nums",
            hidden || !isNegative ? "text-white" : "text-danger",
          ].join(" ")}
        >
          {hidden ? "••••••" : formatted}
        </p>
        <button
          type="button"
          onClick={onToggleHidden}
          aria-label={hidden ? "Mostrar saldo" : "Ocultar saldo"}
          aria-pressed={hidden}
          className="group grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/5 focus-visible:outline-none"
        >
          {hidden ? (
            <EyeOff
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-4 stroke-navy-muted group-hover:stroke-gold"
            />
          ) : (
            <Eye
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-4 stroke-navy-muted group-hover:stroke-gold"
            />
          )}
        </button>
      </div>

      {isNegative && !hidden ? (
        <div className="mt-4">
          <AlertBanner tone="warn">
            Seu saldo está negativo. Para transferir, deposite até o saldo
            ficar positivo novamente. Um depósito será somado ao saldo atual.
          </AlertBanner>
        </div>
      ) : null}

      <div className="mt-6 flex items-start justify-center gap-8 sm:gap-12">
        <QuickActionButton
          label="Transferir"
          onClick={onTransfer}
          icon={
            <ArrowLeftRight
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-5 stroke-current"
            />
          }
        />
        <QuickActionButton
          label="Depositar"
          onClick={onDeposit}
          icon={
            <ArrowDownToLine
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-5 stroke-current"
            />
          }
        />
        <QuickActionButton
          label="Extrato"
          href="/carteira/extrato"
          icon={
            <ReceiptText
              aria-hidden="true"
              strokeWidth={1.7}
              className="size-5 stroke-current"
            />
          }
        />
      </div>
    </section>
  );
};
