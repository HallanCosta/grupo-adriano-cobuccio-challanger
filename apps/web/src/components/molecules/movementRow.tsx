import {
  isReversal,
  movementKindLabel,
  movementTitle,
  type AccountTransaction,
} from "@/lib/accountTypes";
import {
  formatMovementDate,
  formatSignedBrlFromCents,
} from "@/lib/money";

type MovementRowProps = {
  transaction: AccountTransaction;
  onRefund: (transaction: AccountTransaction) => void;
};

export const MovementRow = ({ transaction, onRefund }: MovementRowProps) => {
  const handleRefund = () => onRefund(transaction);
  const reversal = isReversal(transaction);

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-white">
          {movementTitle(transaction)}
        </p>
        <p className="text-xs text-navy-muted">
          {formatMovementDate(transaction.createdAt)} ·{" "}
          {reversal ? (
            <span className="rounded-full bg-brand-yellow/15 px-1.5 py-0.5 font-semibold text-brand-yellow">
              {movementKindLabel(transaction)}
            </span>
          ) : (
            movementKindLabel(transaction)
          )}
          {transaction.refundable ? (
            <>
              {" · "}
              <button
                type="button"
                onClick={handleRefund}
                className="cursor-pointer font-medium text-gold-light hover:underline"
              >
                Devolver
              </button>
            </>
          ) : null}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p
          className={[
            "text-sm font-semibold tabular-nums",
            transaction.amount >= 0 ? "text-ok" : "text-danger",
          ].join(" ")}
        >
          {formatSignedBrlFromCents(transaction.amount)}
        </p>
        {transaction.reversed ? (
          <p className="text-[11px] font-medium text-brand-yellow">Revertida</p>
        ) : reversal ? (
          <p className="text-[11px] font-medium text-brand-yellow">
            Inconsistência
          </p>
        ) : transaction.refunded ? (
          <p className="text-[11px] font-medium text-navy-muted">Devolvido</p>
        ) : transaction.pendingSettlement ? (
          <p className="text-[11px] font-medium text-navy-muted">Em liquidação</p>
        ) : (
          <p className="text-[11px] font-medium text-ok">Concluída</p>
        )}
      </div>
    </li>
  );
};
