"use client";

import { useState, useSyncExternalStore } from "react";
import { AccountNumberLine } from "@/components/molecules/accountNumberLine";
import { AccountUserMenu } from "@/components/molecules/accountUserMenu";
import { AccountBalanceCard } from "@/components/organisms/accountBalanceCard";
import { RecentMovements } from "@/components/organisms/recentMovements";
import type { AccountOverview, AccountTransaction } from "@/lib/accountTypes";
import { DepositDialog } from "./depositDialog";
import { ReversalDialog } from "./reversalDialog";
import { TransferDialog } from "./transferDialog";

const HIDE_BALANCE_KEY = "gac_hide_balance";
const HIDE_BALANCE_EVENT = "gac-hide-balance";

const subscribeHideBalance = (onStoreChange: () => void) => {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(HIDE_BALANCE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(HIDE_BALANCE_EVENT, onStoreChange);
  };
};

const getHideBalanceSnapshot = () =>
  window.localStorage.getItem(HIDE_BALANCE_KEY) === "1";

const getHideBalanceServerSnapshot = () => false;

type AccountHomeProps = {
  firstName: string;
  account: AccountOverview;
  logoutAction: () => Promise<void>;
};

export const AccountHome = ({
  firstName,
  account,
  logoutAction,
}: AccountHomeProps) => {
  const hidden = useSyncExternalStore(
    subscribeHideBalance,
    getHideBalanceSnapshot,
    getHideBalanceServerSnapshot,
  );
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositInstance, setDepositInstance] = useState(0);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferInstance, setTransferInstance] = useState(0);
  const [reversalTarget, setReversalTarget] =
    useState<AccountTransaction | null>(null);
  const [reversalInstance, setReversalInstance] = useState(0);

  const handleToggleHidden = () => {
    const next = !hidden;
    window.localStorage.setItem(HIDE_BALANCE_KEY, next ? "1" : "0");
    window.dispatchEvent(new Event(HIDE_BALANCE_EVENT));
  };

  const handleOpenDeposit = () => {
    setDepositInstance((current) => current + 1);
    setDepositOpen(true);
  };

  const handleCloseDeposit = () => setDepositOpen(false);

  const handleOpenTransfer = () => {
    setTransferInstance((current) => current + 1);
    setTransferOpen(true);
  };

  const handleCloseTransfer = () => setTransferOpen(false);

  const handleDepositFromTransfer = () => {
    setTransferOpen(false);
    handleOpenDeposit();
  };

  const handleOpenReversal = (transaction: AccountTransaction) => {
    setReversalInstance((current) => current + 1);
    setReversalTarget(transaction);
  };

  const handleCloseReversal = () => setReversalTarget(null);

  return (
    <main className="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-6 px-4 py-6 sm:py-8">
      <div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold text-white">Olá, {firstName}</h1>
          <AccountUserMenu firstName={firstName} logoutAction={logoutAction} />
        </div>
        <p className="mt-1 text-sm text-navy-muted">
          Veja seu saldo e suas últimas movimentações.
        </p>
        <AccountNumberLine accountNumber={account.accountNumber} />
      </div>

      <AccountBalanceCard
        balance={account.balance}
        hidden={hidden}
        onToggleHidden={handleToggleHidden}
        onDeposit={handleOpenDeposit}
        onTransfer={handleOpenTransfer}
      />

      <RecentMovements
        transactions={account.transactions}
        onReverse={handleOpenReversal}
      />

      <DepositDialog
        key={depositInstance}
        open={depositOpen}
        currentBalance={account.balance}
        onClose={handleCloseDeposit}
      />

      <TransferDialog
        key={transferInstance}
        open={transferOpen}
        currentBalance={account.balance}
        onClose={handleCloseTransfer}
        onDeposit={handleDepositFromTransfer}
      />

      <ReversalDialog
        key={reversalInstance}
        transaction={reversalTarget}
        onClose={handleCloseReversal}
      />
    </main>
  );
};
