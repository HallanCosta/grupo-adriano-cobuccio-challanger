"use client";

import { useActionState, useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { Button } from "@/components/atoms/button";
import {
  movementTitle,
  type AccountTransaction,
} from "@/lib/accountTypes";
import { formatBrlFromCents, formatReceiptDate } from "@/lib/money";
import { reverseTransaction } from "./reversalActions";
import { initialReversalState } from "./reversalState";

type ReversalDialogProps = {
  transaction: AccountTransaction | null;
  onClose: () => void;
};

export const ReversalDialog = ({
  transaction,
  onClose,
}: ReversalDialogProps) => {
  if (!transaction) return null;

  return (
    <ReversalDialogContent transaction={transaction} onClose={onClose} />
  );
};

const ReversalDialogContent = ({
  transaction,
  onClose,
}: {
  transaction: AccountTransaction;
  onClose: () => void;
}) => {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    reverseTransaction,
    initialReversalState,
  );
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const succeeded = state.status === "success";

  useEffect(() => {
    if (state.status !== "success") return;
    router.refresh();
  }, [state, router]);

  const handleClose = () => {
    if (pending) return;
    onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) handleClose();
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, pending]);

  const title = succeeded ? "Devolução concluída" : "Confirmar devolução";
  const absoluteAmount = Math.abs(transaction.amount);
  const balanceAfter =
    state.status === "success"
      ? state.reversal.balanceAfter
      : transaction.balanceAfter - transaction.amount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      onClick={handleBackdropClick}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reversal-dialog-title"
        className="w-full max-w-md rounded-t-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.35)] sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2
            id="reversal-dialog-title"
            className="text-lg font-semibold text-white"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={pending}
            aria-label="Fechar"
            className="rounded-full p-1 text-navy-muted transition-colors hover:bg-white/5 hover:text-white disabled:opacity-60"
          >
            <X aria-hidden="true" strokeWidth={1.7} className="size-5" />
          </button>
        </div>

        {!succeeded ? (
          <form action={formAction} className="mt-4 space-y-4">
            <input
              type="hidden"
              name="transactionId"
              value={transaction.id}
            />
            <input
              type="hidden"
              name="idempotencyKey"
              value={idempotencyKey}
            />
            <p className="text-sm text-navy-muted">
              Confirme a devolução desta movimentação. Se o valor já tiver sido
              usado, o saldo da carteira pode ficar negativo.
            </p>
            {state.status === "error" ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 text-xs text-danger"
              >
                <CircleAlert
                  aria-hidden="true"
                  strokeWidth={1.7}
                  className="mt-0.5 size-3.5 shrink-0 stroke-danger"
                />
                <span>{state.message}</span>
              </p>
            ) : null}
            <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border text-sm">
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Movimentação</dt>
                <dd className="text-right font-medium text-white">
                  {movementTitle(transaction)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Valor</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatBrlFromCents(absoluteAmount)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Saldo após a devolução</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatBrlFromCents(balanceAfter)}
                </dd>
              </div>
            </dl>
            <div className="flex gap-3 pt-1">
              <Button variant="ghost" onClick={handleClose} disabled={pending}>
                Cancelar
              </Button>
              <Button
                type="submit"
                pending={pending}
                loadingText="Devolvendo…"
              >
                Devolver
              </Button>
            </div>
          </form>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col items-center text-center">
              <CircleCheck
                aria-hidden="true"
                strokeWidth={1.7}
                className="size-12 stroke-ok"
              />
              <p className="mt-3 text-3xl font-semibold text-ok tabular-nums">
                {formatBrlFromCents(state.reversal.amount)}
              </p>
            </div>
            <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border text-sm">
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Tipo</dt>
                <dd className="font-medium text-white">
                  {state.reversal.originalType === "TRANSFER"
                    ? "Devolução de transferência"
                    : "Devolução de depósito"}
                </dd>
              </div>
              {state.reversal.method ? (
                <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <dt className="text-navy-muted">Forma</dt>
                  <dd className="font-medium text-white">
                    {state.reversal.method}
                  </dd>
                </div>
              ) : null}
              {state.reversal.counterpartyName ? (
                <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <dt className="text-navy-muted">Contraparte</dt>
                  <dd className="text-right font-medium text-white">
                    {state.reversal.counterpartyName}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Data</dt>
                <dd className="font-medium text-white">
                  {formatReceiptDate(state.reversal.createdAt)}
                </dd>
              </div>
              <div className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5">
                <dt className="shrink-0 text-navy-muted">Comprovante</dt>
                <dd
                  data-testid="reversal-receipt-id"
                  className="min-w-0 overflow-x-auto font-mono text-[11px] font-medium whitespace-nowrap text-white sm:text-xs"
                >
                  {state.reversal.id}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <dt className="text-navy-muted">Saldo atual</dt>
                <dd className="font-semibold text-white tabular-nums">
                  {formatBrlFromCents(state.reversal.balanceAfter)}
                </dd>
              </div>
            </dl>
            <Button onClick={handleClose}>Fechar</Button>
          </div>
        )}
      </div>
    </div>
  );
};
