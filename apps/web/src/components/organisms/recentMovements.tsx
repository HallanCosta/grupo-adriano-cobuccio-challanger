import {
  movementKindLabel,
  movementTitle,
  type AccountTransaction,
} from "@/lib/accountTypes";
import {
  formatMovementDate,
  formatSignedBrlFromCents,
} from "@/lib/money";

type RecentMovementsProps = {
  transactions: AccountTransaction[];
  onReverse: (transaction: AccountTransaction) => void;
};

export const RecentMovements = ({
  transactions,
  onReverse,
}: RecentMovementsProps) => (
  <section
    aria-labelledby="movements-heading"
    className="rounded-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.25)] backdrop-blur-[8px] sm:p-6"
  >
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 id="movements-heading" className="text-base font-semibold text-white">
        Últimas movimentações
      </h2>
      <span
        aria-disabled="true"
        className="cursor-not-allowed text-xs font-medium text-navy-muted opacity-60"
      >
        Ver extrato completo
      </span>
    </div>

    {transactions.length === 0 ? (
      <p className="py-6 text-center text-sm text-navy-muted">
        Nenhuma movimentação encontrada.
      </p>
    ) : (
      <ul className="divide-y divide-navy-card-border">
        {transactions.map((transaction) => (
          <MovementItem
            key={transaction.id}
            transaction={transaction}
            onReverse={onReverse}
          />
        ))}
      </ul>
    )}
  </section>
);

type MovementItemProps = {
  transaction: AccountTransaction;
  onReverse: (transaction: AccountTransaction) => void;
};

const MovementItem = ({ transaction, onReverse }: MovementItemProps) => {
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
