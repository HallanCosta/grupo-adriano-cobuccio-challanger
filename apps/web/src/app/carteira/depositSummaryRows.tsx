import { formatBrlFromCents, formatSignedBrlFromCents } from "@/lib/money";

type DepositSummaryRowsProps = {
  currentBalance: number;
  depositCents: number;
};

const amountClassName = (cents: number): string =>
  cents < 0 ? "text-danger" : "text-white";

export const DepositSummaryRows = ({
  currentBalance,
  depositCents,
}: DepositSummaryRowsProps) => {
  const nextBalance = currentBalance + depositCents;

  return (
    <dl className="divide-y divide-navy-card-border rounded-xl border border-navy-card-border">
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
        <dt className="text-navy-muted">Saldo atual</dt>
        <dd className={`font-medium tabular-nums ${amountClassName(currentBalance)}`}>
          {formatBrlFromCents(currentBalance)}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
        <dt className="text-navy-muted">Depósito</dt>
        <dd className="font-medium text-ok tabular-nums">
          {formatSignedBrlFromCents(depositCents)}
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
        <dt className="font-medium text-white">Novo saldo</dt>
        <dd className={`font-semibold tabular-nums ${amountClassName(nextBalance)}`}>
          {formatBrlFromCents(nextBalance)}
        </dd>
      </div>
    </dl>
  );
};
