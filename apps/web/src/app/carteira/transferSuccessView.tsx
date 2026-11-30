import { CircleCheck } from "lucide-react";
import { Button } from "@/components/atoms/button";
import { formatBrlFromCents, formatReceiptDate } from "@/lib/money";
import type { TransferSuccess } from "./transferState";

type TransferSuccessViewProps = {
  transfer: TransferSuccess;
  onClose: () => void;
};

export const TransferSuccessView = ({
  transfer,
  onClose,
}: TransferSuccessViewProps) => (
  <div className="mt-4 space-y-4">
    <div className="flex flex-col items-center text-center">
      <CircleCheck
        aria-hidden="true"
        strokeWidth={1.7}
        className="size-12 stroke-ok"
      />
      <p className="mt-3 text-3xl font-semibold text-ok tabular-nums">
        {formatBrlFromCents(transfer.amount)}
      </p>
    </div>
    <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border text-sm">
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <dt className="text-navy-muted">Destinatário</dt>
        <dd className="font-medium text-white">{transfer.destinationDisplayName}</dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <dt className="text-navy-muted">Conta</dt>
        <dd className="font-mono font-medium text-white">
          {transfer.destinationAccountNumber}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <dt className="text-navy-muted">Data</dt>
        <dd className="font-medium text-white">
          {formatReceiptDate(transfer.createdAt)}
        </dd>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5">
        <dt className="shrink-0 text-navy-muted">Comprovante</dt>
        <dd
          data-testid="transfer-receipt-id"
          className="min-w-0 overflow-x-auto font-mono text-[11px] font-medium whitespace-nowrap text-white sm:text-xs"
        >
          {transfer.id}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5">
        <dt className="text-navy-muted">Saldo atual</dt>
        <dd className="font-semibold text-white tabular-nums">
          {formatBrlFromCents(transfer.balanceAfter)}
        </dd>
      </div>
    </dl>
    <Button onClick={onClose}>Fechar</Button>
  </div>
);
