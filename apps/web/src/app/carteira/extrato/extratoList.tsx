"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { MovementRow } from "@/components/molecules/movementRow";
import type { AccountTransaction } from "@/lib/accountTypes";
import { ReversalDialog } from "@/app/carteira/reversalDialog";
import { loadExtratoPage } from "./actions";

type ExtratoListProps = {
  initialTransactions: AccountTransaction[];
  initialNextCursor: string | null;
};

const mergeTransactions = (
  incoming: AccountTransaction[],
  current: AccountTransaction[],
): AccountTransaction[] => {
  if (current.length === 0) {
    return incoming;
  }
  const currentById = new Map(
    current.map((transaction) => [transaction.id, transaction]),
  );
  const prepended: AccountTransaction[] = [];
  for (const transaction of incoming) {
    const existing = currentById.get(transaction.id);
    if (existing) {
      currentById.set(transaction.id, transaction);
    } else {
      prepended.push(transaction);
    }
  }
  return [
    ...prepended,
    ...current.map((transaction) => currentById.get(transaction.id) ?? transaction),
  ];
};

export const ExtratoList = ({
  initialTransactions,
  initialNextCursor,
}: ExtratoListProps) => {
  const [transactions, setTransactions] = useState(initialTransactions);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reversalTarget, setReversalTarget] =
    useState<AccountTransaction | null>(null);
  const [reversalInstance, setReversalInstance] = useState(0);
  const [previousInitialTransactions, setPreviousInitialTransactions] =
    useState(initialTransactions);
  const sentinelRef = useRef<HTMLDivElement>(null);

  if (initialTransactions !== previousInitialTransactions) {
    setPreviousInitialTransactions(initialTransactions);
    setTransactions((current) =>
      mergeTransactions(initialTransactions, current),
    );
  }

  const handleReverse = (transaction: AccountTransaction) => {
    setReversalInstance((current) => current + 1);
    setReversalTarget(transaction);
  };

  const handleCloseReversal = () => setReversalTarget(null);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || isLoading) {
      return;
    }
    setIsLoading(true);
    setError(null);
    const result = await loadExtratoPage(nextCursor);
    if (!result.ok) {
      setError(result.message);
      setIsLoading(false);
      return;
    }
    setTransactions((current) => {
      const seen = new Set(current.map((item) => item.id));
      return [
        ...current,
        ...result.transactions.filter((item) => !seen.has(item.id)),
      ];
    });
    setNextCursor(result.nextCursor);
    setIsLoading(false);
  }, [isLoading, nextCursor]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !nextCursor) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void handleLoadMore();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [handleLoadMore, nextCursor]);

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-6 px-4 py-6 sm:py-8">
      <div>
        <Link
          href="/carteira"
          className="inline-flex items-center gap-2 text-sm font-medium text-gold-light hover:underline"
        >
          <ArrowLeft
            aria-hidden="true"
            strokeWidth={1.7}
            className="size-4 shrink-0"
          />
          Voltar à carteira
        </Link>
        <h1 className="mt-4 text-2xl font-semibold text-white">Extrato</h1>
        <p className="mt-1 text-sm text-navy-muted">
          Todas as movimentações da sua conta, das mais recentes às mais
          antigas.
        </p>
      </div>

      <section className="rounded-2xl border border-navy-card-border bg-navy-card p-5 shadow-[0_30px_80px_rgba(0,0,0,0.25)] backdrop-blur-[8px] sm:p-6">
        {transactions.length === 0 ? (
          <p className="py-6 text-center text-sm text-navy-muted">
            Nenhuma movimentação encontrada.
          </p>
        ) : (
          <ul
            data-testid="extrato-list"
            className="divide-y divide-navy-card-border"
          >
            {transactions.map((transaction) => (
              <MovementRow
                key={transaction.id}
                transaction={transaction}
                onReverse={handleReverse}
              />
            ))}
          </ul>
        )}

        {error ? (
          <p className="mt-4 text-center text-sm text-danger">{error}</p>
        ) : null}

        {nextCursor ? (
          <div
            ref={sentinelRef}
            data-testid="extrato-load-more"
            className="h-8"
          />
        ) : null}

        {isLoading ? (
          <p className="mt-4 text-center text-sm text-navy-muted">
            Carregando mais movimentações…
          </p>
        ) : null}

        {!nextCursor && transactions.length > 0 && !isLoading ? (
          <p
            data-testid="extrato-end"
            className="mt-4 text-center text-sm text-navy-muted"
          >
            Você viu todas as movimentações.
          </p>
        ) : null}
      </section>

      <ReversalDialog
        key={reversalInstance}
        transaction={reversalTarget}
        onClose={handleCloseReversal}
      />
    </main>
  );
};
