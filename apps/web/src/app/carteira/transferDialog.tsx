"use client";

import {
  useActionState,
  useEffect,
  useState,
  type MouseEvent,
} from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, X } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { DepositAmountField } from "@/components/molecules/depositAmountField";
import { TransferAccountField } from "@/components/molecules/transferAccountField";
import { isTransferDestinationAccountNumber } from "@/lib/accountNumber";
import { formatBrlFromCents } from "@/lib/money";
import { lookupRecipient, transferFunds } from "./transferActions";
import {
  initialTransferState,
  type TransferRecipient,
} from "./transferState";
import { TransferBlockedView } from "./transferBlockedView";
import { TransferSuccessView } from "./transferSuccessView";

type TransferStep = "form" | "confirm" | "success";

type TransferDialogProps = {
  open: boolean;
  currentBalance: number;
  onClose: () => void;
  onDeposit: () => void;
};

export const TransferDialog = ({
  open,
  currentBalance,
  onClose,
  onDeposit,
}: TransferDialogProps) => {
  if (!open) return null;

  return (
    <TransferDialogContent
      currentBalance={currentBalance}
      onClose={onClose}
      onDeposit={onDeposit}
    />
  );
};

const TransferDialogContent = ({
  currentBalance,
  onClose,
  onDeposit,
}: Omit<TransferDialogProps, "open">) => {
  const isNegative = currentBalance < 0;

  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    transferFunds,
    initialTransferState,
  );
  const [formStep, setFormStep] = useState<"form" | "confirm">("form");
  const [accountNumber, setAccountNumber] = useState("");
  const [cents, setCents] = useState(0);
  const [accountError, setAccountError] = useState("");
  const [amountError, setAmountError] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [recipient, setRecipient] = useState<TransferRecipient | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const step: TransferStep =
    state.status === "success" ? "success" : formStep;
  const busy = pending || lookingUp;

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) handleClose();
  };

  const handleAccountNumberChange = (value: string) => {
    setAccountNumber(value);
    setAccountError("");
    setLookupError("");
    setRecipient(null);
    setIdempotencyKey("");
  };

  const handleCentsChange = (nextCents: number) => {
    setCents(nextCents);
    setAmountError("");
    setIdempotencyKey("");
  };

  const handleContinue = async () => {
    const trimmed = accountNumber.trim();
    let valid = true;
    if (!isTransferDestinationAccountNumber(trimmed)) {
      setAccountError(
        "Informe um número de conta válido (8 dígitos, hífen e dígito verificador).",
      );
      valid = false;
    }
    if (cents <= 0) {
      setAmountError("Informe um valor maior que zero.");
      valid = false;
    } else if (cents > currentBalance) {
      setAmountError("Saldo insuficiente.");
      valid = false;
    }
    if (!valid) return;

    setLookingUp(true);
    setLookupError("");
    const result = await lookupRecipient(trimmed);
    setLookingUp(false);

    if (result.status !== "success") {
      if (result.status === "error") {
        setLookupError(result.message);
        if (result.fieldErrors.destinationAccountNumber) {
          setAccountError(result.fieldErrors.destinationAccountNumber);
        }
      }
      return;
    }

    setRecipient(result.recipient);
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
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, busy]);

  const nextBalance = currentBalance - cents;
  const title =
    step === "form"
      ? "Transferir"
      : step === "confirm"
        ? "Confirmar transferência"
        : state.status === "success" &&
            state.transfer.status === "PENDING_SETTLEMENT"
          ? "Transferência enviada"
          : "Transferência concluída";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="transfer-title"
        className="relative w-full max-w-[34rem] overflow-x-hidden rounded-t-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.45)] sm:rounded-2xl sm:p-6"
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar janela"
          disabled={busy}
          className="absolute top-4 right-4 grid size-8 cursor-pointer place-items-center rounded-full text-navy-muted hover:bg-white/5 hover:text-white disabled:cursor-not-allowed"
        >
          <X
            aria-hidden="true"
            strokeWidth={1.7}
            className="size-4 stroke-current"
          />
        </button>

        <h2 id="transfer-title" className="pr-8 text-lg font-semibold text-white">
          {title}
        </h2>

        {isNegative ? (
          <TransferBlockedView onDeposit={onDeposit} onClose={handleClose} />
        ) : null}

        {!isNegative && step === "form" ? (
          <div className="mt-1 space-y-4">
            <p className="text-sm text-navy-muted">
              Envie dinheiro para outra conta pelo número da carteira.
            </p>
            <TransferAccountField
              value={accountNumber}
              error={accountError}
              onChange={handleAccountNumberChange}
            />
            <DepositAmountField
              id="transfer-amount"
              label="Valor da transferência"
              cents={cents}
              error={amountError}
              onCentsChange={handleCentsChange}
            />
            {lookupError ? (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-danger">
                <CircleAlert
                  aria-hidden="true"
                  strokeWidth={1.7}
                  className="mt-0.5 size-3.5 shrink-0 stroke-danger"
                />
                <span>{lookupError}</span>
              </p>
            ) : null}
            <div className="flex gap-3 pt-1">
              <Button variant="ghost" onClick={handleClose} disabled={busy}>
                Cancelar
              </Button>
              <Button onClick={handleContinue} pending={lookingUp} loadingText="Consultando…">
                Continuar
              </Button>
            </div>
          </div>
        ) : null}

        {!isNegative && step === "confirm" && recipient ? (
          <form action={formAction} className="mt-1 space-y-4">
            <p className="text-sm text-navy-muted">
              Confira os dados do destinatário antes de confirmar.
            </p>
            <input type="hidden" name="amount" value={String(cents)} />
            <input
              type="hidden"
              name="destinationAccountNumber"
              value={recipient.accountNumber}
            />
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
                <dt className="text-navy-muted">Destinatário</dt>
                <dd className="font-medium text-white">{recipient.displayName}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <dt className="text-navy-muted">Conta</dt>
                <dd className="font-mono text-sm font-medium text-white">
                  {recipient.accountNumber}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <dt className="text-navy-muted">Valor</dt>
                <dd className="font-medium text-white tabular-nums">
                  {formatBrlFromCents(cents)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <dt className="text-navy-muted">Novo saldo</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatBrlFromCents(nextBalance)}
                </dd>
              </div>
            </dl>
            <div className="flex gap-3 pt-1">
              <Button variant="ghost" onClick={handleBack} disabled={pending}>
                Voltar
              </Button>
              <Button type="submit" pending={pending} loadingText="Confirmando…">
                Confirmar transferência
              </Button>
            </div>
          </form>
        ) : null}

        {!isNegative && step === "success" && state.status === "success" ? (
          <TransferSuccessView
            transfer={state.transfer}
            onClose={handleClose}
          />
        ) : null}
      </div>
    </div>
  );
};
