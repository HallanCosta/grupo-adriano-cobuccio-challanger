import Link from "next/link";
import { MovementRow } from "@/components/molecules/movementRow";
import type { AccountTransaction } from "@/lib/accountTypes";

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
    <div className="mb-4 flex items-start justify-between gap-3">
      <div>
        <h2 id="movements-heading" className="text-base font-semibold text-white">
          Últimas movimentações
        </h2>
        <p className="mt-1 text-xs text-navy-muted">
          Mostrando as 6 mais recentes
        </p>
      </div>
      <Link
        href="/carteira/extrato"
        className="shrink-0 text-xs font-medium text-gold-light hover:underline"
      >
        Ver extrato completo
      </Link>
    </div>

    {transactions.length === 0 ? (
      <p className="py-6 text-center text-sm text-navy-muted">
        Nenhuma movimentação encontrada.
      </p>
    ) : (
      <ul
        data-testid="recent-movements"
        className="divide-y divide-navy-card-border"
      >
        {transactions.map((transaction) => (
          <MovementRow
            key={transaction.id}
            transaction={transaction}
            onReverse={onReverse}
          />
        ))}
      </ul>
    )}
  </section>
);
