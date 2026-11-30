import {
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
  onReverse: (transaction: AccountTransaction) => void;
};

export const MovementRow = ({ transaction, onReverse }: MovementRowProps) => {
  const handleReverse = () => onReverse(transaction);

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-white">
          {movementTitle(transaction)}
        </p>
        <p className="text-xs text-navy-muted">
          {formatMovementDate(transaction.createdAt)} ·{" "}
          {movementKindLabel(transaction.type)}
          {transaction.reversible ? (
            <>
              {" · "}
              <button
                type="button"
                onClick={handleReverse}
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
          <p className="text-[11px] font-medium text-navy-muted">Devolvido</p>
        ) : (
          <p className="text-[11px] font-medium text-ok">Concluída</p>
        )}
      </div>
    </li>
  );
};
