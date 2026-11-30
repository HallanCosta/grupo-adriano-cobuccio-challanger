"use client";

import {
  useActionState,
  useEffect,
  useState,
  type MouseEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/atoms/button";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { AlertBanner } from "@/components/molecules/alertBanner";
import { DepositAmountField } from "@/components/molecules/depositAmountField";
import { DepositMethodChips } from "@/components/molecules/depositMethodChips";
import type { DepositMethod } from "@/lib/accountTypes";
import {
  formatBrlFromCents,
  formatReceiptDate,
} from "@/lib/money";
import { depositFunds } from "./actions";
import { DepositSummaryRows } from "./depositSummaryRows";
import { initialDepositState } from "./depositState";

type DepositStep = "form" | "confirm" | "success";

type DepositDialogProps = {
  open: boolean;
  currentBalance: number;
  onClose: () => void;
};

export const DepositDialog = ({
  open,
  currentBalance,
  onClose,
}: DepositDialogProps) => {
  if (!open) return null;

  return (
    <DepositDialogContent currentBalance={currentBalance} onClose={onClose} />
  );
};

const DepositDialogContent = ({
  currentBalance,
  onClose,
}: Omit<DepositDialogProps, "open">) => {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    depositFunds,
    initialDepositState,
  );
  const [formStep, setFormStep] = useState<"form" | "confirm">("form");
  const [cents, setCents] = useState(0);
  const [method, setMethod] = useState<DepositMethod>("Pix");
  const [amountError, setAmountError] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const step: DepositStep =
    state.status === "success" ? "success" : formStep;

  const handleClose = () => {
    if (pending) return;
    onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) handleClose();
  };

  const handleCentsChange = (nextCents: number) => {
    setCents(nextCents);
    setAmountError("");
    setIdempotencyKey("");
  };

  const handleMethodChange = (nextMethod: DepositMethod) => {
    setMethod(nextMethod);
    setIdempotencyKey("");
  };

  const handleContinue = () => {
    if (cents <= 0) {
      setAmountError("Informe um valor maior que zero.");
      return;
    }
    setIdempotencyKey((current) => current || crypto.randomUUID());
    setFormStep("confirm");
  };

  const handleBack = () => setFormStep("form");

  useEffect(() => {
    if (state.status !== "success") return;
    router.refresh();
  }, [state, router]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, pending]);

  const nextBalance = currentBalance + cents;
  const title =
    step === "form"
      ? "Depositar"
      : step === "confirm"
        ? "Confirmar depósito"
        : "Depósito concluído";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="deposit-title"
        className="relative w-full max-w-[34rem] overflow-x-hidden rounded-t-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.45)] sm:rounded-2xl sm:p-6"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar janela"
          disabled={pending}
          className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-full text-navy-muted hover:bg-white/5 hover:text-white disabled:cursor-not-allowed"
        >
          <X
            aria-hidden="true"
            strokeWidth={1.7}
            className="size-4 stroke-current"
          />
        </button>

        <h2 id="deposit-title" className="pr-8 text-lg font-semibold text-white">
          {title}
        </h2>

        {step === "form" ? (
          <div className="mt-1 space-y-4">
            <p className="text-sm text-navy-muted">
              Adicione dinheiro à sua carteira.
            </p>
            {currentBalance < 0 ? (
              <AlertBanner tone="warn">
                Seu saldo está negativo ({formatBrlFromCents(currentBalance)}). O
                valor depositado será somado ao saldo atual, ou seja, primeiro
                cobre o negativo.
              </AlertBanner>
            ) : null}
            <DepositAmountField
              cents={cents}
              error={amountError}
              onCentsChange={handleCentsChange}
            />
            <DepositMethodChips value={method} onChange={handleMethodChange} />
            {cents > 0 && currentBalance < 0 ? (
              <DepositSummaryRows
                currentBalance={currentBalance}
                depositCents={cents}
              />
            ) : null}
            <div className="flex gap-3 pt-1">
              <Button variant="ghost" onClick={handleClose}>
                Cancelar
              </Button>
              <Button onClick={handleContinue}>Continuar</Button>
            </div>
          </div>
        ) : null}

        {step === "confirm" ? (
          <form action={formAction} className="mt-1 space-y-4">
            <p className="text-sm text-navy-muted">
              Confira os dados antes de confirmar.
            </p>
            <input type="hidden" name="amount" value={String(cents)} />
            <input type="hidden" name="method" value={method} />
            <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
            {state.status === "error" ? (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-danger">
                <CircleAlert
                  aria-hidden="true"
                  strokeWidth={1.7}
                  className="mt-0.5 size-3.5 shrink-0 stroke-danger"
                />
                <span>{state.message}</span>
              </p>
            ) : null}
            <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border">
              <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <dt className="text-navy-muted">Forma</dt>
                <dd className="font-medium text-white">{method}</dd>
              </div>
            </dl>
            <DepositSummaryRows
              currentBalance={currentBalance}
              depositCents={cents}
            />
            {nextBalance < 0 ? (
              <AlertBanner tone="info">
                Mesmo com este depósito o saldo continua negativo.
              </AlertBanner>
            ) : null}
            <div className="flex gap-3 pt-1">
              <Button variant="ghost" onClick={handleBack} disabled={pending}>
                Voltar
              </Button>
              <Button
                type="submit"
                pending={pending}
                loadingText="Confirmando…"
              >
                Confirmar depósito
              </Button>
            </div>
          </form>
        ) : null}

        {step === "success" && state.status === "success" ? (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col items-center text-center">
              <CircleCheck
                aria-hidden="true"
                strokeWidth={1.7}
                className="size-12 stroke-ok"
              />
              <p className="mt-3 text-3xl font-semibold text-ok tabular-nums">
                {formatBrlFromCents(state.deposit.amount)}
              </p>
            </div>
            <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border text-sm">
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Forma</dt>
                <dd className="font-medium text-white">{state.deposit.method}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Data</dt>
                <dd className="font-medium text-white">
                  {formatReceiptDate(state.deposit.createdAt)}
                </dd>
              </div>
              <div className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5">
                <dt className="shrink-0 text-navy-muted">Comprovante</dt>
                <dd
                  data-testid="deposit-receipt-id"
                  className="min-w-0 overflow-x-auto font-mono text-[11px] font-medium whitespace-nowrap text-white sm:text-xs"
                >
                  {state.deposit.id}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Saldo atual</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatBrlFromCents(state.deposit.balanceAfter)}
                </dd>
              </div>
            </dl>
            <Button onClick={handleClose}>Fechar</Button>
          </div>
        ) : null}
      </div>
    </div>
  );
};
